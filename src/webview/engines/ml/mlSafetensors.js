/* Safetensors: an 8-byte little-endian length N, then N bytes of JSON (tensor names, dtypes, shapes, byte offsets and an
 * optional __metadata__ map), then the raw data. Only the JSON header is read; tensor data is never touched. Offsets are
 * checked against the file and against shape times dtype size. Classic script (window.UVMlSafetensors) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'));
    else root.UVMlSafetensors = factory(root.UVMlBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const DTYPE_BYTES = { BOOL: 1, U8: 1, I8: 1, F8_E5M2: 1, F8_E4M3: 1, F8_E8M0: 1, I16: 2, U16: 2, F16: 2, BF16: 2, I32: 4, U32: 4, F32: 4, I64: 8, U64: 8, F64: 8, C64: 8 };
    const MAX_KEYS = 200000;

    function looksLikeSafetensors(bytes) {
        if (bytes.length < 10) return false;
        const n = Number(new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true));
        return n > 1 && n <= bytes.length - 8 && bytes[8] === 0x7b;
    }

    function describeSafetensors(bytes) {
        if (bytes.length < 8) throw new B.MlParseError('The file is too short to be a safetensors file.');
        const n = new B.Cursor(bytes, 0).u64();
        if (n > B.LIMITS.headerBytes) throw new B.MlParseError('The safetensors header is larger than ' + B.formatBytes(B.LIMITS.headerBytes) + '.');
        if (n > bytes.length - 8) throw new B.MlParseError('The header length is larger than the file.');
        if (bytes[8] !== 0x7b) throw new B.MlParseError('The safetensors header is not JSON.');
        let header;
        try {
            header = JSON.parse(B.utf8(bytes, 8, 8 + n));
        } catch {
            throw new B.MlParseError('The safetensors header is not valid JSON.');
        }
        if (!header || typeof header !== 'object' || Array.isArray(header)) throw new B.MlParseError('The safetensors header is not an object.');
        const dataSize = bytes.length - 8 - n;
        const warnings = [];
        const tensors = [];
        let metadata = [];
        let keysSeen = 0;
        let truncatedKeys = false;
        for (const key of Object.keys(header)) {
            if (++keysSeen > MAX_KEYS) { truncatedKeys = true; break; }
            const value = header[key];
            if (key === '__metadata__') {
                if (value && typeof value === 'object') metadata = Object.keys(value).slice(0, B.LIMITS.keyValues).map((k) => [B.clean(k, 120), B.clean(typeof value[k] === 'string' ? value[k] : JSON.stringify(value[k]))]);
                continue;
            }
            if (!value || typeof value !== 'object' || typeof value.dtype !== 'string' || !Array.isArray(value.shape) || !Array.isArray(value.data_offsets) || value.data_offsets.length !== 2) {
                warnings.push({ level: 'warn', text: 'Tensor "' + B.clean(key, 80) + '" has a malformed entry and was skipped.' });
                continue;
            }
            const [begin, end] = value.data_offsets;
            if (!Number.isSafeInteger(begin) || !Number.isSafeInteger(end) || begin < 0 || end < begin) {
                warnings.push({ level: 'warn', text: 'Tensor "' + B.clean(key, 80) + '" has invalid data offsets and was skipped.' });
                continue;
            }
            const elements = B.product(value.shape);
            tensors.push({ name: B.clean(key, 200), dtype: B.clean(value.dtype, 20), shape: value.shape, elements, begin, end });
        }
        if (truncatedKeys) warnings.push({ level: 'info', text: 'The header lists more than ' + MAX_KEYS + ' tensors; only the first ones are counted.' });
        tensors.sort((a, b) => a.begin - b.begin);

        let params = 0;
        let outOfRange = 0;
        let sizeMismatch = 0;
        let overlap = 0;
        let previousEnd = 0;
        const byDtype = new Map();
        for (const t of tensors) {
            if (t.elements !== null) params += t.elements;
            const size = t.end - t.begin;
            const entry = byDtype.get(t.dtype) || { tensors: 0, params: 0, bytes: 0 };
            entry.tensors++;
            entry.params += t.elements || 0;
            entry.bytes += size;
            byDtype.set(t.dtype, entry);
            if (t.end > dataSize) outOfRange++;
            const per = DTYPE_BYTES[t.dtype];
            if (per !== undefined && t.elements !== null && t.elements * per !== size) sizeMismatch++;
            if (t.begin < previousEnd) overlap++;
            previousEnd = Math.max(previousEnd, t.end);
        }
        if (outOfRange) warnings.push({ level: 'warn', text: outOfRange + ' tensor(s) point past the end of the file: it may be cut off or damaged.' });
        if (sizeMismatch) warnings.push({ level: 'warn', text: sizeMismatch + ' tensor(s) have a byte size that does not match their shape and dtype.' });
        if (overlap) warnings.push({ level: 'warn', text: overlap + ' tensor(s) overlap another tensor in the data area.' });

        const summary = [['Format', 'Safetensors'], ['Tensors', tensors.length.toLocaleString('en-US')], ['Parameters', params.toLocaleString('en-US') + ' (' + B.formatCount(params) + ')'], ['Tensor data size', B.formatBytes(previousEnd)], ['Header size', B.formatBytes(n)], ['File size', B.formatBytes(bytes.length)]];
        const sections = [];
        sections.push({ title: 'Data types', note: '', columns: ['Type', 'Tensors', 'Parameters', 'Size'], rows: Array.from(byDtype, ([k, v]) => [k, String(v.tensors), v.params.toLocaleString('en-US'), B.formatBytes(v.bytes)]) });
        if (metadata.length) sections.push({ title: 'Metadata', note: '', columns: ['Key', 'Value'], rows: metadata });
        const listed = tensors.slice(0, B.LIMITS.rows);
        sections.push({
            title: 'Tensors',
            note: tensors.length > listed.length ? 'Only the first ' + listed.length + ' of ' + tensors.length + ' tensors are listed (in file order).' : '',
            filter: true,
            columns: ['Name', 'Type', 'Shape', 'Parameters', 'Offsets', 'Size'],
            rows: listed.map((t) => [t.name, t.dtype, '[' + t.shape.map((d) => (Number.isSafeInteger(d) ? d : '?')).join(', ') + ']', t.elements === null ? '' : t.elements.toLocaleString('en-US'), t.begin + ' to ' + t.end, B.formatBytes(t.end - t.begin)]),
        });
        return { format: 'Safetensors', summary, sections, warnings };
    }

    return { looksLikeSafetensors, describeSafetensors };
});
