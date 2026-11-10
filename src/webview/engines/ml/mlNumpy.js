/* NumPy files: .npy (one array) and .npz (a zip of .npy files). Only the header is parsed, plus a short preview of
 * the first values of a plain numeric array; the array data is never loaded. An object array is a pickle inside the
 * npy file; it is reported, never unpickled. Classic script (window.UVMlNumpy) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'), require('./mlZip.js'));
    else root.UVMlNumpy = factory(root.UVMlBytes, root.UVMlZip);
})(typeof self !== 'undefined' ? self : this, function (B, Z) {
    'use strict';

    const MAGIC = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59];
    const PREVIEW = 16;
    const KINDS = { b: 'boolean', i: 'signed integer', u: 'unsigned integer', f: 'floating point', c: 'complex', m: 'timedelta', M: 'datetime', O: 'Python object', S: 'bytes string', U: 'Unicode string', V: 'raw bytes' };

    function isNpy(bytes) {
        return bytes.length >= 10 && MAGIC.every((b, i) => bytes[i] === b);
    }

    /** Reads the header dictionary text: { 'descr': '<f4', 'fortran_order': False, 'shape': (3, 4), } */
    function parseHeaderText(text) {
        const descrMatch = /'descr'\s*:\s*('(?:[^'\\]|\\.)*'|\[[\s\S]*?\]\s*(?=,\s*'))/.exec(text);
        const orderMatch = /'fortran_order'\s*:\s*(True|False)/.exec(text);
        const shapeMatch = /'shape'\s*:\s*\(([^)]*)\)/.exec(text);
        if (!descrMatch || !orderMatch || !shapeMatch) throw new B.MlParseError('The NumPy header is not in the expected form.');
        const shape = shapeMatch[1].split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
            if (!/^\d{1,16}$/.test(s)) throw new B.MlParseError('The array shape in the header is not valid.');
            return Number(s);
        });
        if (shape.length > 64) throw new B.MlParseError('The array has too many dimensions.');
        const rawDescr = descrMatch[1];
        const descr = rawDescr.startsWith("'") ? rawDescr.slice(1, -1) : rawDescr;
        return { descr, structured: !rawDescr.startsWith("'"), fortran: orderMatch[1] === 'True', shape };
    }

    function dtypeInfo(descr) {
        const m = /^([<>|=]?)([a-zA-Z])(\d*)(?:\[(\w+)\])?$/.exec(descr);
        if (!m) return null;
        const kind = m[2];
        const size = m[3] === '' ? 1 : Number(m[3]);
        const order = m[1] === '>' ? 'big endian' : m[1] === '<' ? 'little endian' : 'not applicable';
        return { kind, size, order, big: m[1] === '>', name: KINDS[kind] || 'unknown', unit: m[4] || '' };
    }

    /** The header of a .npy file: dtype, shape, order, where the data starts. */
    function parseNpyHeader(bytes) {
        if (!isNpy(bytes)) throw new B.MlParseError('The NumPy signature is missing.');
        const major = bytes[6];
        const minor = bytes[7];
        if (major < 1 || major > 3) throw new B.MlParseError('NumPy file format version ' + major + '.' + minor + ' is not supported.');
        const c = new B.Cursor(bytes, 8);
        const headerLen = major === 1 ? c.u16() : c.u32();
        if (headerLen > 1024 * 1024) throw new B.MlParseError('The NumPy header is larger than expected.');
        const raw = c.take(headerLen);
        const text = major === 3 ? B.utf8(raw, 0, raw.length) : B.latin1.decode(raw);
        const h = parseHeaderText(text);
        return Object.assign(h, { major, minor, dataStart: c.pos, headerText: B.clean(text.trim(), 600), dtype: h.structured ? null : dtypeInfo(h.descr) });
    }

    function readValue(view, at, dt) {
        const le = !dt.big;
        switch (dt.kind) {
            case 'b': return view.getUint8(at) ? 'True' : 'False';
            case 'i': return dt.size === 1 ? view.getInt8(at) : dt.size === 2 ? view.getInt16(at, le) : dt.size === 4 ? view.getInt32(at, le) : String(view.getBigInt64(at, le));
            case 'u': return dt.size === 1 ? view.getUint8(at) : dt.size === 2 ? view.getUint16(at, le) : dt.size === 4 ? view.getUint32(at, le) : String(view.getBigUint64(at, le));
            case 'f': return dt.size === 2 ? B.halfToNumber(view.getUint16(at, le)) : dt.size === 4 ? view.getFloat32(at, le) : view.getFloat64(at, le);
            case 'c': return dt.size === 8 ? view.getFloat32(at, le) + ', ' + view.getFloat32(at + 4, le) + 'j' : view.getFloat64(at, le) + ', ' + view.getFloat64(at + 8, le) + 'j';
            default: return null;
        }
    }

    function previewValues(bytes, h, count) {
        const dt = h.dtype;
        if (!dt || h.fortran) return null;
        const supported = (dt.kind === 'b' && dt.size === 1) || ((dt.kind === 'i' || dt.kind === 'u') && [1, 2, 4, 8].includes(dt.size)) || (dt.kind === 'f' && [2, 4, 8].includes(dt.size)) || (dt.kind === 'c' && [8, 16].includes(dt.size));
        if (!supported) return null;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const out = [];
        const available = Math.floor((bytes.length - h.dataStart) / dt.size);
        const n = Math.min(count, available);
        for (let i = 0; i < n; i++) {
            const v = readValue(view, h.dataStart + i * dt.size, dt);
            out.push(typeof v === 'number' ? String(Number(v.toPrecision(7))) : String(v));
        }
        return out;
    }

    /** Builds the display model of a .npy file. `pickleScan` (optional) is used on object arrays only. */
    function describeNpy(bytes, pickleScan) {
        const h = parseNpyHeader(bytes);
        const elements = B.product(h.shape);
        const summary = [['Format', 'NumPy array (.npy), format version ' + h.major + '.' + h.minor], ['Shape', '(' + h.shape.join(', ') + (h.shape.length === 1 ? ',' : '') + ')'], ['Dimensions', String(h.shape.length)]];
        const warnings = [];
        if (elements !== null) summary.push(['Elements', elements.toLocaleString('en-US')]);
        summary.push(['Element type', h.descr.length > 80 ? 'structured (see header)' : h.descr]);
        if (h.dtype) {
            summary.push(['Kind', h.dtype.name + (h.dtype.unit ? ' (' + h.dtype.unit + ')' : '')], ['Bytes per element', String(h.dtype.size)], ['Byte order', h.dtype.order]);
        } else {
            summary.push(['Kind', 'structured record or unknown']);
        }
        summary.push(['Memory order', h.fortran ? 'column-major (Fortran)' : 'row-major (C)'], ['Header size', B.formatBytes(h.dataStart)], ['Data size in file', B.formatBytes(bytes.length - h.dataStart)]);
        if (h.dtype && h.dtype.kind !== 'O' && elements !== null && h.dtype.size > 0) {
            const expected = elements * h.dtype.size;
            summary.push(['Expected data size', B.formatBytes(expected)]);
            if (bytes.length - h.dataStart < expected) warnings.push({ level: 'warn', text: 'The file is shorter than its header says: it may be cut off.' });
            else if (bytes.length - h.dataStart > expected) warnings.push({ level: 'info', text: 'The file has extra bytes after the array data.' });
        }
        const sections = [];
        const preview = previewValues(bytes, h, PREVIEW);
        if (preview && preview.length) {
            sections.push({ title: 'First values', note: 'Only the first ' + preview.length + ' values are read; the rest of the array is not loaded.', columns: ['Index', 'Value'], rows: preview.map((v, i) => [String(i), v]) });
        } else if (h.dtype && h.dtype.kind !== 'O') {
            sections.push({ title: 'First values', note: 'A value preview is not shown for this element type or memory order.', columns: [], rows: [] });
        }
        if (h.dtype && h.dtype.kind === 'O') {
            warnings.push({ level: 'critical', text: 'This is an object array. Its contents are a Python pickle, which can run code when NumPy loads it with allow_pickle. FileGrix does not decode it.' });
            if (pickleScan) pickleScan(bytes.subarray(h.dataStart), warnings, sections);
        }
        sections.push({ title: 'Header', note: '', columns: [], rows: [], pre: h.headerText });
        return { format: 'NumPy array', summary, sections, warnings };
    }

    function npyDescription(entryName, prefix) {
        try {
            const h = parseNpyHeader(prefix);
            const elements = B.product(h.shape);
            return { shape: '(' + h.shape.join(', ') + (h.shape.length === 1 ? ',' : '') + ')', dtype: h.descr.length > 40 ? 'structured' : h.descr, elements, object: !!(h.dtype && h.dtype.kind === 'O'), note: '' };
        } catch (err) {
            return { shape: '', dtype: '', elements: null, object: false, note: err instanceof B.MlParseError ? err.message : 'Not readable.' };
        }
    }

    /** Builds the display model of a .npz file: every .npy entry with its dtype and shape. */
    async function describeNpz(bytes, inflate) {
        const listing = Z.listZip(bytes);
        const rows = [];
        const warnings = [];
        let objectArrays = 0;
        let totalSize = 0;
        let shown = 0;
        for (const entry of listing.entries) {
            totalSize += entry.size;
            if (shown >= B.LIMITS.rows) break;
            shown++;
            const isNpyEntry = /\.npy$/i.test(entry.name);
            let d = { shape: '', dtype: '', elements: null, object: false, note: isNpyEntry ? '' : 'not a .npy entry' };
            if (isNpyEntry) {
                try {
                    const prefix = await Z.readEntry(bytes, entry, B.LIMITS.entryPrefix, inflate);
                    d = prefix ? npyDescription(entry.name, prefix) : Object.assign(d, { note: entry.encrypted ? 'encrypted' : 'compression method ' + entry.method + ' not read' });
                } catch (err) {
                    d.note = err instanceof Error ? B.clean(err.message, 120) : 'Not readable.';
                }
            }
            if (d.object) objectArrays++;
            rows.push([entry.name.replace(/\.npy$/i, ''), d.dtype, d.shape, d.elements === null ? '' : d.elements.toLocaleString('en-US'), B.formatBytes(entry.size), entry.method === 0 ? 'stored' : entry.method === 8 ? 'deflate' : 'method ' + entry.method, d.note]);
        }
        if (objectArrays) warnings.push({ level: 'critical', text: objectArrays + ' array(s) hold Python objects (pickle). They can run code if loaded with allow_pickle. FileGrix does not decode them.' });
        const summary = [['Format', 'NumPy archive (.npz)'], ['Arrays', String(listing.total)], ['Uncompressed size', B.formatBytes(totalSize)], ['File size', B.formatBytes(bytes.length)]];
        const sections = [{ title: 'Arrays', note: listing.truncated || listing.total > rows.length ? 'Only the first ' + rows.length + ' of ' + listing.total + ' entries are listed.' : '', columns: ['Name', 'Element type', 'Shape', 'Elements', 'Size', 'Storage', 'Note'], rows }];
        return { format: 'NumPy archive', summary, sections, warnings };
    }

    return { isNpy, parseNpyHeader, describeNpy, describeNpz };
});
