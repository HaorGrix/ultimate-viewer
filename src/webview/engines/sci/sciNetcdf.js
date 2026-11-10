/* NetCDF classic reader (CDF-1, CDF-2 with 64-bit offsets, CDF-5 with 64-bit counts). It parses the whole header:
 * dimensions, global attributes, variables with their dimensions, types and attributes, and previews the first values
 * of each variable from the data section. NetCDF-4 files are HDF5 and go through sciHdf5.js. Header lists have count
 * limits and every read is bounds checked. Pure code. Loaded as a classic script (window.UVSciNetcdf) and through require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./sciBytes.js'));
    else root.UVSciNetcdf = factory(root.UVSciBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const { LIMITS, SciError } = B;
    const MAX_ITEMS = 4096;
    // nc_type -> [name, size, kind]
    const TYPES = {
        1: ['byte', 1, 'int'], 2: ['char', 1, 'char'], 3: ['short', 2, 'int'], 4: ['int', 4, 'int'], 5: ['float', 4, 'float'], 6: ['double', 8, 'float'],
        7: ['ubyte', 1, 'uint'], 8: ['ushort', 2, 'uint'], 9: ['uint', 4, 'uint'], 10: ['int64', 8, 'int'], 11: ['uint64', 8, 'uint'],
    };

    function isClassic(bytes) {
        return bytes.length >= 4 && bytes[0] === 0x43 && bytes[1] === 0x44 && bytes[2] === 0x46 && (bytes[3] === 1 || bytes[3] === 2 || bytes[3] === 5);
    }

    function parseNetcdf(bytes) {
        if (!isClassic(bytes)) throw new SciError('This is not a classic NetCDF file (the CDF signature is missing).');
        const version = bytes[3];
        const wide = version === 5;
        const budget = new B.Budget();
        const notes = [];
        let pos = 4;
        const count = () => { const v = wide ? B.uint(bytes, pos, 8, false) : B.u32(bytes, pos, false); pos += wide ? 8 : 4; return v; };
        const int32 = () => { const v = B.u32(bytes, pos, false); pos += 4; return v; };
        const name = () => {
            const len = count();
            if (len > 1 << 16) throw new SciError('A name in the header is too long.');
            B.need(bytes, pos, len);
            const s = B.text(bytes, pos, len, false);
            pos += Math.ceil(len / 4) * 4;
            return s;
        };
        const list = (tag) => {
            const t = int32();
            const n = count();
            if (t === 0 && n === 0) return 0;
            if (t !== tag) throw new SciError('A header list has an unexpected marker.');
            if (n > MAX_ITEMS) throw new SciError('A header list has more than ' + MAX_ITEMS + ' entries.');
            return n;
        };
        const numrecs = count();
        const dims = [];
        const nd = list(0x0a);
        for (let i = 0; i < nd; i++) { budget.tick(); dims.push({ name: name(), length: count() }); }

        const attrList = () => {
            const out = [];
            const n = list(0x0c);
            for (let i = 0; i < n; i++) {
                budget.tick();
                const an = name();
                const type = int32();
                const len = count();
                const t = TYPES[type];
                if (!t) throw new SciError('An attribute has an unknown type (' + type + ').');
                const bytesLen = len * t[1];
                B.need(bytes, pos, bytesLen);
                let value;
                if (t[2] === 'char') value = B.text(bytes, pos, len, true);
                else {
                    const vals = B.decodeNumbers(bytes, pos, len, t[2], t[1], false);
                    value = len === 1 ? vals[0] : '[' + vals.join(', ') + (len > vals.length ? ', ...' : '') + ']';
                }
                pos += Math.ceil(bytesLen / 4) * 4;
                if (out.length < LIMITS.maxAttrs) out.push({ name: B.cleanText(an, 80), type: t[0], value: B.cleanText(value, LIMITS.maxString), dims: null });
                else if (out.length === LIMITS.maxAttrs) { out.push(null); notes.push('A list has more than ' + LIMITS.maxAttrs + ' attributes; the rest are not listed.'); }
            }
            return out.filter(Boolean);
        };
        const globalAttrs = attrList();

        const vars = [];
        let nv = 0;
        if (pos + 8 <= bytes.length) nv = list(0x0b);
        else notes.push('The variable list is missing: the file ends right after the attributes.');
        for (let i = 0; i < nv; i++) {
            budget.tick();
            const vn = name();
            const rank = count();
            if (rank > 1024) throw new SciError('A variable has too many dimensions.');
            const ids = [];
            for (let d = 0; d < rank; d++) ids.push(count());
            const attrs = attrList();
            const type = int32();
            const vsize = count();
            const begin = version === 1 ? B.u32(bytes, pos, false) : B.uint(bytes, pos, 8, false);
            pos += version === 1 ? 4 : 8;
            if (!TYPES[type]) throw new SciError('Variable "' + B.cleanText(vn, 40) + '" has an unknown type (' + type + ').');
            if (ids.some((id) => id >= dims.length)) throw new SciError('Variable "' + B.cleanText(vn, 40) + '" refers to a dimension that does not exist.');
            vars.push({ name: vn, ids, attrs, type, vsize, begin });
        }

        const recordDim = dims.findIndex((d) => d.length === 0);
        const isRecord = (v) => v.ids.length > 0 && v.ids[0] === recordDim && recordDim >= 0;
        const recSize = vars.filter(isRecord).reduce((a, v) => a + v.vsize, 0);

        const root = B.makeNode('group', '');
        root.rows.push(['Dimensions', dims.map((d) => B.cleanText(d.name, 40) + ' = ' + (d.length === 0 ? 'unlimited (' + numrecs + ' now)' : d.length)).join(', ') || 'none']);
        root.attrs = globalAttrs;
        for (const v of vars) {
            if (!budget.takeNode()) { notes.push('The file has more than ' + LIMITS.maxNodes + ' variables; the rest are not listed.'); break; }
            const node = B.makeNode('variable', v.name);
            const t = TYPES[v.type];
            node.dtype = t[0];
            const lens = v.ids.map((id) => (dims[id].length === 0 ? numrecs : dims[id].length));
            node.dims = lens;
            node.rows.push(['Dimensions', v.ids.map((id) => B.cleanText(dims[id].name, 40)).join(', ') || 'scalar']);
            if (isRecord(v)) node.rows.push(['Storage', 'record variable (interleaved with other record variables)']);
            node.attrs = v.attrs;
            const perRecord = isRecord(v) ? B.countOf(lens.slice(1)) : B.countOf(lens);
            const total = B.countOf(lens);
            if (total > 0 && Number.isFinite(perRecord)) {
                const n = Math.min(perRecord, LIMITS.maxPreview);
                if (v.begin + n * t[1] > bytes.length) node.notes.push('The values lie outside the file (the file looks cut short).');
                else if (t[2] === 'char') node.preview = { values: [B.cleanText(B.text(bytes, v.begin, Math.min(perRecord, LIMITS.maxString), true))], total, text: true };
                else node.preview = { values: B.decodeNumbers(bytes, v.begin, n, t[2], t[1], false), total };
            }
            if (isRecord(v) && recSize > 0 && numrecs > 1) node.rows.push(['Record size', recSize + ' bytes']);
            root.children.push(node);
        }
        B.assignPaths(root, null);
        const label = version === 1 ? 'NetCDF classic (CDF-1)' : version === 2 ? 'NetCDF 64-bit offset (CDF-2)' : 'NetCDF 64-bit data (CDF-5)';
        return {
            format: label,
            title: label,
            summary: [['Format', label], ['Dimensions', String(dims.length)], ['Variables', String(vars.length)], ['Global attributes', String(globalAttrs.length)], ['Records', String(numrecs)]],
            notes,
            root,
            truncated: budget.nodesExceeded,
        };
    }

    return { parseNetcdf, isClassic, TYPES };
});
