/* GGUF (llama.cpp model files): magic "GGUF", a version, a tensor count and a key-value count, then the key-value
 * metadata, then one info record per tensor (name, dimensions, quantisation type, offset). Only this header is read;
 * tensor data is never loaded. Large arrays (a tokenizer vocabulary) are walked but only a count and a short sample are
 * kept. Classic script (window.UVMlGguf) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'));
    else root.UVMlGguf = factory(root.UVMlBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const VALUE_TYPES = ['uint8', 'int8', 'uint16', 'int16', 'uint32', 'int32', 'float32', 'bool', 'string', 'array', 'uint64', 'int64', 'float64'];
    const FIXED_SIZE = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
    // ggml tensor types: name, elements per block, bytes per block
    const GGML = {
        0: ['F32', 1, 4], 1: ['F16', 1, 2], 2: ['Q4_0', 32, 18], 3: ['Q4_1', 32, 20], 6: ['Q5_0', 32, 22], 7: ['Q5_1', 32, 24], 8: ['Q8_0', 32, 34], 9: ['Q8_1', 32, 36],
        10: ['Q2_K', 256, 84], 11: ['Q3_K', 256, 110], 12: ['Q4_K', 256, 144], 13: ['Q5_K', 256, 176], 14: ['Q6_K', 256, 210], 15: ['Q8_K', 256, 292],
        16: ['IQ2_XXS', 256, 66], 17: ['IQ2_XS', 256, 74], 18: ['IQ3_XXS', 256, 98], 19: ['IQ1_S', 256, 50], 20: ['IQ4_NL', 32, 18], 21: ['IQ3_S', 256, 110],
        22: ['IQ2_S', 256, 82], 23: ['IQ4_XS', 256, 136], 24: ['I8', 1, 1], 25: ['I16', 1, 2], 26: ['I32', 1, 4], 27: ['I64', 1, 8], 28: ['F64', 1, 8], 29: ['IQ1_M', 256, 56], 30: ['BF16', 1, 2],
    };
    const FILE_TYPES = { 0: 'all F32', 1: 'mostly F16', 2: 'mostly Q4_0', 3: 'mostly Q4_1', 7: 'mostly Q8_0', 8: 'mostly Q5_0', 9: 'mostly Q5_1', 10: 'mostly Q2_K', 11: 'mostly Q3_K_S', 12: 'mostly Q3_K_M', 13: 'mostly Q3_K_L', 14: 'mostly Q4_K_S', 15: 'mostly Q4_K_M', 16: 'mostly Q5_K_S', 17: 'mostly Q5_K_M', 18: 'mostly Q6_K', 32: 'mostly BF16' };
    const WALK_BUDGET = 4000000;
    const SAMPLE = 6;

    function looksLikeGguf(bytes) {
        return bytes.length >= 8 && bytes[0] === 0x47 && bytes[1] === 0x47 && bytes[2] === 0x55 && bytes[3] === 0x46;
    }

    function describeGguf(bytes) {
        if (!looksLikeGguf(bytes)) throw new B.MlParseError('The GGUF signature is missing.');
        const c = new B.Cursor(bytes, 4);
        const version = c.u32();
        if (version < 1 || version > 3) {
            if ((version >>> 24) !== 0) throw new B.MlParseError('This GGUF file uses a byte order (big endian) that is not supported.');
            throw new B.MlParseError('GGUF version ' + version + ' is not supported.');
        }
        const wide = version >= 2;
        const readLen = () => (wide ? c.u64() : c.u32());
        const tensorCount = readLen();
        const kvCount = readLen();
        const warnings = [];
        let budget = WALK_BUDGET;

        const readString = (cap) => {
            const len = readLen();
            if (len > c.remaining()) throw new B.MlParseError('A string in the GGUF header runs past the end of the file.');
            return c.text(len, cap);
        };

        const readScalar = (type) => {
            switch (type) {
                case 0: return String(c.u8());
                case 1: return String(c.i8());
                case 2: return String(c.u16());
                case 3: return String(c.i16());
                case 4: return String(c.u32());
                case 5: return String(c.i32());
                case 6: return String(Number(c.f32().toPrecision(7)));
                case 7: return c.u8() ? 'true' : 'false';
                case 8: return readString(B.LIMITS.textChars);
                case 10: return String(c.u64());
                case 11: return String(c.i64());
                case 12: return String(Number(c.f64().toPrecision(15)));
                default: throw new B.MlParseError('Unknown GGUF value type ' + type + '.');
            }
        };

        const readValue = (type, depth) => {
            if (type !== 9) return readScalar(type);
            if (depth > 2) throw new B.MlParseError('GGUF arrays are nested too deeply.');
            const elementType = c.u32();
            const count = readLen();
            const sample = [];
            if (elementType in FIXED_SIZE) {
                const bytesTotal = count * FIXED_SIZE[elementType];
                if (!Number.isSafeInteger(bytesTotal) || bytesTotal > c.remaining()) throw new B.MlParseError('A GGUF array runs past the end of the file.');
                const head = Math.min(count, SAMPLE);
                for (let i = 0; i < head; i++) sample.push(readScalar(elementType));
                c.skip((count - head) * FIXED_SIZE[elementType]);
            } else {
                for (let i = 0; i < count; i++) {
                    if (--budget < 0) throw new B.MlParseError('The GGUF metadata is too large to walk safely.');
                    const v = elementType === 8 ? readString(60) : readValue(elementType, depth + 1);
                    if (i < SAMPLE) sample.push(v);
                }
            }
            return 'array of ' + count.toLocaleString('en-US') + ' ' + (VALUE_TYPES[elementType] || 'unknown') + (sample.length ? ': ' + sample.join(', ') + (count > sample.length ? ', ...' : '') : '');
        };

        const kv = [];
        const map = new Map();
        let metadataComplete = true;
        try {
            if (kvCount > c.remaining()) throw new B.MlParseError('The key-value count is larger than the file.');
            for (let i = 0; i < kvCount; i++) {
                if (--budget < 0) throw new B.MlParseError('The GGUF metadata is too large to walk safely.');
                const key = readString(200);
                const type = c.u32();
                const value = readValue(type, 0);
                if (kv.length < B.LIMITS.keyValues) kv.push([key, value, VALUE_TYPES[type] || 'unknown']);
                map.set(key, value);
            }
        } catch (err) {
            if (!(err instanceof B.MlParseError)) throw err;
            metadataComplete = false;
            warnings.push({ level: 'warn', text: 'The metadata could not be read to the end (' + err.message + ') so the tensor list is not available.' });
        }

        const tensors = [];
        let dataBytes = 0;
        let params = 0;
        let unknownTypes = 0;
        const byType = new Map();
        if (metadataComplete) {
            try {
                if (tensorCount > c.remaining()) throw new B.MlParseError('The tensor count is larger than the file.');
                for (let i = 0; i < tensorCount; i++) {
                    const name = readString(200);
                    const nDims = c.u32();
                    if (nDims > 8) throw new B.MlParseError('A tensor has more than 8 dimensions.');
                    const dims = [];
                    for (let d = 0; d < nDims; d++) dims.push(wide ? c.u64() : c.u32());
                    const type = c.u32();
                    const offset = c.u64();
                    const elements = B.product(dims);
                    const info = GGML[type];
                    let size = null;
                    if (info && elements !== null && elements % info[1] === 0) size = (elements / info[1]) * info[2];
                    if (!info) unknownTypes++;
                    const typeName = info ? info[0] : 'type ' + type;
                    const agg = byType.get(typeName) || { tensors: 0, params: 0, bytes: 0 };
                    agg.tensors++;
                    agg.params += elements || 0;
                    agg.bytes += size || 0;
                    byType.set(typeName, agg);
                    params += elements || 0;
                    dataBytes += size || 0;
                    if (tensors.length < B.LIMITS.rows) tensors.push([name, typeName, '[' + dims.join(', ') + ']', elements === null ? '' : elements.toLocaleString('en-US'), String(offset), size === null ? '' : B.formatBytes(size)]);
                }
            } catch (err) {
                if (!(err instanceof B.MlParseError)) throw err;
                warnings.push({ level: 'warn', text: 'The tensor list could not be read to the end (' + err.message + ').' });
            }
        }
        if (unknownTypes) warnings.push({ level: 'info', text: unknownTypes + ' tensor(s) use a quantisation type this viewer does not know; their sizes are not counted.' });

        const alignmentRaw = Number(map.get('general.alignment'));
        const arch = map.get('general.architecture');
        const fileType = map.get('general.file_type');
        const summary = [['Format', 'GGUF version ' + version], ['Tensors', tensorCount.toLocaleString('en-US')], ['Metadata entries', kvCount.toLocaleString('en-US')]];
        if (arch) summary.push(['Architecture', arch]);
        if (map.has('general.name')) summary.push(['Name', map.get('general.name')]);
        if (fileType !== undefined) summary.push(['File type', FILE_TYPES[Number(fileType)] || 'code ' + fileType]);
        if (arch && map.has(arch + '.context_length')) summary.push(['Context length', map.get(arch + '.context_length')]);
        if (arch && map.has(arch + '.block_count')) summary.push(['Layers', map.get(arch + '.block_count')]);
        if (arch && map.has(arch + '.embedding_length')) summary.push(['Embedding size', map.get(arch + '.embedding_length')]);
        if (tensors.length) summary.push(['Parameters', params.toLocaleString('en-US') + ' (' + B.formatCount(params) + ')'], ['Tensor data size', B.formatBytes(dataBytes)]);
        summary.push(['Data alignment', String(Number.isSafeInteger(alignmentRaw) && alignmentRaw > 0 ? alignmentRaw : 32)], ['File size', B.formatBytes(bytes.length)]);

        const sections = [];
        if (byType.size) sections.push({ title: 'Quantisation types', note: '', columns: ['Type', 'Tensors', 'Parameters', 'Size'], rows: Array.from(byType, ([k, v]) => [k, String(v.tensors), v.params.toLocaleString('en-US'), B.formatBytes(v.bytes)]) });
        sections.push({ title: 'Metadata', note: kvCount > kv.length ? 'Only the first ' + kv.length + ' of ' + kvCount + ' entries are listed.' : '', filter: true, columns: ['Key', 'Value', 'Type'], rows: kv });
        if (tensors.length || tensorCount) {
            sections.push({ title: 'Tensors', note: tensorCount > tensors.length ? 'Only the first ' + tensors.length + ' of ' + tensorCount + ' tensors are listed.' : '', filter: true, columns: ['Name', 'Type', 'Dimensions', 'Parameters', 'Offset in data', 'Size'], rows: tensors });
        }
        return { format: 'GGUF', summary, sections, warnings };
    }

    return { looksLikeGguf, describeGguf };
});
