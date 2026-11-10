/* TensorFlow Lite models (FlatBuffers, identifier "TFL3"). A FlatBuffer is read through offsets, so every access here is
 * bounds-checked. Reads the version, description, operator codes, per-subgraph inputs, outputs, tensors and operator
 * counts, the size of the weight buffers and the metadata names. Weights are never decoded. If the structure cannot be
 * read safely, the header and size are shown instead. Classic script (window.UVMlTflite) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'));
    else root.UVMlTflite = factory(root.UVMlBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const OPS = ('ADD AVERAGE_POOL_2D CONCATENATION CONV_2D DEPTHWISE_CONV_2D DEPTH_TO_SPACE DEQUANTIZE EMBEDDING_LOOKUP FLOOR FULLY_CONNECTED HASHTABLE_LOOKUP L2_NORMALIZATION L2_POOL_2D '
        + 'LOCAL_RESPONSE_NORMALIZATION LOGISTIC LSH_PROJECTION LSTM MAX_POOL_2D MUL RELU RELU_N1_TO_1 RELU6 RESHAPE RESIZE_BILINEAR RNN SOFTMAX SPACE_TO_DEPTH SVDF TANH CONCAT_EMBEDDINGS SKIP_GRAM '
        + 'CALL CUSTOM EMBEDDING_LOOKUP_SPARSE PAD UNIDIRECTIONAL_SEQUENCE_RNN GATHER BATCH_TO_SPACE_ND SPACE_TO_BATCH_ND TRANSPOSE MEAN SUB DIV SQUEEZE UNIDIRECTIONAL_SEQUENCE_LSTM STRIDED_SLICE '
        + 'BIDIRECTIONAL_SEQUENCE_RNN EXP TOPK_V2 SPLIT LOG_SOFTMAX DELEGATE BIDIRECTIONAL_SEQUENCE_LSTM CAST PRELU MAXIMUM ARG_MAX MINIMUM LESS NEG PADV2 GREATER GREATER_EQUAL LESS_EQUAL SELECT SLICE SIN '
        + 'TRANSPOSE_CONV SPARSE_TO_DENSE TILE EXPAND_DIMS EQUAL NOT_EQUAL LOG SUM SQRT RSQRT SHAPE POW ARG_MIN FAKE_QUANT REDUCE_PROD REDUCE_MAX PACK LOGICAL_OR ONE_HOT LOGICAL_AND LOGICAL_NOT UNPACK '
        + 'REDUCE_MIN FLOOR_DIV REDUCE_ANY SQUARE ZEROS_LIKE FILL FLOOR_MOD RANGE RESIZE_NEAREST_NEIGHBOR LEAKY_RELU SQUARED_DIFFERENCE MIRROR_PAD ABS SPLIT_V UNIQUE CEIL REVERSE_V2 ADD_N GATHER_ND COS WHERE '
        + 'RANK ELU REVERSE_SEQUENCE MATRIX_DIAG QUANTIZE MATRIX_SET_DIAG ROUND HARD_SWISH IF WHILE NON_MAX_SUPPRESSION_V4 NON_MAX_SUPPRESSION_V5 SCATTER_ND SELECT_V2 DENSIFY SEGMENT_SUM BATCH_MATMUL '
        + 'PLACEHOLDER_FOR_GREATER_OP_CODES CUMSUM CALL_ONCE BROADCAST_TO RFFT2D CONV_3D IMAG REAL COMPLEX_ABS HASHTABLE HASHTABLE_FIND HASHTABLE_IMPORT HASHTABLE_SIZE REDUCE_ALL CONV_3D_TRANSPOSE '
        + 'VAR_HANDLE READ_VARIABLE ASSIGN_VARIABLE BROADCAST_ARGS RANDOM_STANDARD_NORMAL BUCKETIZE RANDOM_UNIFORM MULTINOMIAL GELU DYNAMIC_UPDATE_SLICE RELU_0_TO_1 UNSORTED_SEGMENT_PROD '
        + 'UNSORTED_SEGMENT_MAX UNSORTED_SEGMENT_SUM ATAN2 UNSORTED_SEGMENT_MIN SIGN BITCAST BITWISE_XOR RIGHT_SHIFT').split(' ');
    const TENSOR_TYPES = ['FLOAT32', 'FLOAT16', 'INT32', 'UINT8', 'INT64', 'STRING', 'BOOL', 'INT16', 'COMPLEX64', 'INT8', 'FLOAT64', 'COMPLEX128', 'UINT64', 'RESOURCE', 'VARIANT', 'UINT32', 'UINT16', 'INT4'];
    const MAX_SUBGRAPHS = 64;
    const MAX_OPERATORS = 2000000;

    function hasIdentifier(bytes) {
        return bytes.length >= 8 && bytes[4] === 0x54 && bytes[5] === 0x46 && bytes[6] === 0x4c && bytes[7] === 0x33;
    }

    /** Bounds-checked FlatBuffer access. A table is a position; a field is read through its vtable. */
    class Flat {
        constructor(bytes) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        }

        check(pos, n) {
            if (!Number.isSafeInteger(pos) || pos < 0 || pos + n > this.bytes.length) throw new B.MlParseError('An offset in the model points outside the file.');
        }

        u8(pos) { this.check(pos, 1); return this.view.getUint8(pos); }
        i8(pos) { this.check(pos, 1); return this.view.getInt8(pos); }
        u16(pos) { this.check(pos, 2); return this.view.getUint16(pos, true); }
        u32(pos) { this.check(pos, 4); return this.view.getUint32(pos, true); }
        i32(pos) { this.check(pos, 4); return this.view.getInt32(pos, true); }

        /** Position of a field's value inside a table, or 0 when the field is absent. */
        field(table, index) {
            const vtable = table - this.i32(table);
            const vsize = this.u16(vtable);
            const slot = 4 + index * 2;
            if (slot + 2 > vsize) return 0;
            const off = this.u16(vtable + slot);
            return off === 0 ? 0 : table + off;
        }

        indirect(pos) { return pos + this.u32(pos); }

        table(table, index) {
            const p = this.field(table, index);
            return p ? this.indirect(p) : 0;
        }

        vector(table, index) {
            const p = this.field(table, index);
            if (!p) return { start: 0, length: 0 };
            const v = this.indirect(p);
            const length = this.u32(v);
            return { start: v + 4, length };
        }

        /** Checks that a vector of `length` elements of `size` bytes fits in the file. */
        fit(vec, size) {
            this.check(vec.start, vec.length * size);
            return vec;
        }

        string(table, index, max) {
            const v = this.vector(table, index);
            if (!v.start) return '';
            this.check(v.start, v.length);
            return B.clean(B.utf8(this.bytes, v.start, v.start + Math.min(v.length, (max || 200) * 4)), max || 200);
        }

        int(table, index, size, signed, fallback) {
            const p = this.field(table, index);
            if (!p) return fallback;
            if (size === 1) return signed ? this.i8(p) : this.u8(p);
            return signed ? this.i32(p) : this.u32(p);
        }
    }

    function describeTflite(bytes) {
        if (!hasIdentifier(bytes)) throw new B.MlParseError('The TFLite signature (TFL3) is missing.');
        const base = [['Format', 'TensorFlow Lite model'], ['File size', B.formatBytes(bytes.length)]];
        try {
            return readModel(bytes);
        } catch (err) {
            if (!(err instanceof B.MlParseError)) throw err;
            return {
                format: 'TensorFlow Lite',
                summary: base,
                sections: [],
                warnings: [{ level: 'warn', text: 'The model structure could not be read safely (' + err.message + '). Only the header and size are shown.' }],
            };
        }
    }

    function readModel(bytes) {
        const f = new Flat(bytes);
        const model = f.indirect(0);
        const warnings = [];
        const version = f.int(model, 0, 4, false, 0);
        const description = f.string(model, 3, 300);

        const codes = f.fit(f.vector(model, 1), 4);
        const opNames = [];
        for (let i = 0; i < Math.min(codes.length, B.LIMITS.rows); i++) {
            const t = f.indirect(codes.start + i * 4);
            const deprecated = f.int(t, 0, 1, true, 0);
            const code = Math.max(f.int(t, 3, 4, true, 0), deprecated);
            const custom = f.string(t, 1, 100);
            const name = code === 32 && custom ? 'CUSTOM: ' + custom : OPS[code] || 'BUILTIN_' + code;
            opNames.push(name + (f.int(t, 2, 4, true, 1) > 1 ? ' (v' + f.int(t, 2, 4, true, 1) + ')' : ''));
        }

        const buffers = f.fit(f.vector(model, 4), 4);
        let weightBytes = 0;
        const bufferSize = [];
        for (let i = 0; i < Math.min(buffers.length, B.LIMITS.scanItems); i++) {
            const t = f.indirect(buffers.start + i * 4);
            const data = f.vector(t, 0);
            bufferSize.push(data.length);
            weightBytes += data.length;
        }

        const subgraphs = f.fit(f.vector(model, 2), 4);
        if (subgraphs.length > MAX_SUBGRAPHS) warnings.push({ level: 'info', text: 'The model has ' + subgraphs.length + ' subgraphs; only the first ' + MAX_SUBGRAPHS + ' are read.' });
        const opCounts = new Map();
        const sections = [];
        let totalTensors = 0;
        let totalOperators = 0;
        const ioRows = [];
        for (let s = 0; s < Math.min(subgraphs.length, MAX_SUBGRAPHS); s++) {
            const sg = f.indirect(subgraphs.start + s * 4);
            const sgName = f.string(sg, 4, 100) || 'subgraph ' + s;
            const tensors = f.fit(f.vector(sg, 0), 4);
            totalTensors += tensors.length;
            const describeTensor = (index) => {
                if (index < 0 || index >= tensors.length) return [String(index), '?', '?'];
                const t = f.indirect(tensors.start + index * 4);
                const shape = f.fit(f.vector(t, 0), 4);
                const dims = [];
                for (let d = 0; d < Math.min(shape.length, 16); d++) dims.push(f.i32(shape.start + d * 4));
                const type = f.int(t, 1, 1, true, 0);
                return [f.string(t, 3, 200) || 'tensor ' + index, TENSOR_TYPES[type] || 'type ' + type, '[' + dims.join(', ') + ']'];
            };
            const inputs = f.fit(f.vector(sg, 1), 4);
            const outputs = f.fit(f.vector(sg, 2), 4);
            for (let i = 0; i < Math.min(inputs.length, 256); i++) ioRows.push([sgName, 'input'].concat(describeTensor(f.i32(inputs.start + i * 4))));
            for (let i = 0; i < Math.min(outputs.length, 256); i++) ioRows.push([sgName, 'output'].concat(describeTensor(f.i32(outputs.start + i * 4))));
            const operators = f.fit(f.vector(sg, 3), 4);
            for (let i = 0; i < operators.length; i++) {
                if (++totalOperators > MAX_OPERATORS) { warnings.push({ level: 'info', text: 'More than ' + MAX_OPERATORS.toLocaleString('en-US') + ' operators; counts stop there.' }); break; }
                const op = f.indirect(operators.start + i * 4);
                const idx = f.int(op, 0, 4, false, 0);
                const name = idx < opNames.length ? opNames[idx].replace(/ \(v\d+\)$/, '') : 'operator code ' + idx;
                opCounts.set(name, (opCounts.get(name) || 0) + 1);
            }
        }
        if (ioRows.length) sections.push({ title: 'Inputs and outputs', note: '', columns: ['Subgraph', 'Role', 'Name', 'Type', 'Shape'], rows: ioRows.slice(0, B.LIMITS.rows) });
        sections.push({ title: 'Operators used', note: '', columns: ['Operator', 'Count'], rows: Array.from(opCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, B.LIMITS.rows).map(([k, v]) => [k, String(v)]) });
        if (opNames.length) sections.push({ title: 'Operator codes', note: opNames.length < codes.length ? 'Only the first ' + opNames.length + ' of ' + codes.length + ' are listed.' : '', columns: ['Operator'], rows: opNames.map((n) => [n]) });

        const metadata = f.fit(f.vector(model, 6), 4);
        const metaRows = [];
        for (let i = 0; i < Math.min(metadata.length, 200); i++) {
            const t = f.indirect(metadata.start + i * 4);
            const buf = f.int(t, 1, 4, false, 0);
            metaRows.push([f.string(t, 0, 120), buf < bufferSize.length ? B.formatBytes(bufferSize[buf]) : '?']);
        }
        if (metaRows.length) sections.push({ title: 'Metadata', note: 'Names and sizes only; the metadata content is not decoded.', columns: ['Name', 'Size'], rows: metaRows });

        const summary = [['Format', 'TensorFlow Lite model'], ['Schema version', String(version)]];
        if (description) summary.push(['Description', description]);
        summary.push(['Subgraphs', String(subgraphs.length)], ['Tensors', totalTensors.toLocaleString('en-US')], ['Operators', totalOperators.toLocaleString('en-US')], ['Operator codes', String(codes.length)], ['Buffers', String(buffers.length)], ['Weight and constant data', B.formatBytes(weightBytes)], ['File size', B.formatBytes(bytes.length)]);
        return { format: 'TensorFlow Lite', summary, sections, warnings };
    }

    return { hasIdentifier, describeTflite };
});
