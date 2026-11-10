/* ONNX models (protobuf ModelProto). Reads the model header, opsets, the main graph's inputs, outputs, operator
 * counts and initializers (names, types, shapes, sizes). Weight bytes are never copied or decoded. Operators inside
 * nested sub-graphs (If, Loop, Scan) and model functions are not counted. Classic script (window.UVMlOnnx) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'), require('./mlProto.js'));
    else root.UVMlOnnx = factory(root.UVMlBytes, root.UVMlProto);
})(typeof self !== 'undefined' ? self : this, function (B, P) {
    'use strict';

    const TYPES = ['UNDEFINED', 'FLOAT', 'UINT8', 'INT8', 'UINT16', 'INT16', 'INT32', 'INT64', 'STRING', 'BOOL', 'FLOAT16', 'DOUBLE', 'UINT32', 'UINT64', 'COMPLEX64', 'COMPLEX128', 'BFLOAT16', 'FLOAT8E4M3FN', 'FLOAT8E4M3FNUZ', 'FLOAT8E5M2', 'FLOAT8E5M2FNUZ', 'UINT4', 'INT4'];
    const TYPE_BYTES = { FLOAT: 4, UINT8: 1, INT8: 1, UINT16: 2, INT16: 2, INT32: 4, INT64: 8, BOOL: 1, FLOAT16: 2, DOUBLE: 8, UINT32: 4, UINT64: 8, COMPLEX64: 8, COMPLEX128: 16, BFLOAT16: 2, FLOAT8E4M3FN: 1, FLOAT8E4M3FNUZ: 1, FLOAT8E5M2: 1, FLOAT8E5M2FNUZ: 1 };
    const MAX_NODES = 2000000;

    const typeName = (n) => TYPES[n] || 'type ' + n;

    function shapeText(bytes, shapeField, budget) {
        if (!shapeField) return 'unknown rank';
        const dims = P.allOf(P.readFields(bytes, shapeField.start, shapeField.end, budget), 1);
        return '[' + dims.slice(0, 32).map((d) => {
            const f = P.readFields(bytes, d.start, d.end, budget);
            const value = P.firstOf(f, 1);
            if (value) return String(value.value);
            const param = P.firstOf(f, 2);
            return param ? B.clean(P.textOf(bytes, param, 40), 40) : '?';
        }).join(', ') + ']';
    }

    /** ValueInfoProto: a graph input or output with its element type and shape. */
    function valueInfo(bytes, field, budget) {
        const f = P.readFields(bytes, field.start, field.end, budget);
        const name = P.textOf(bytes, P.firstOf(f, 1), 200);
        const typeField = P.firstOf(f, 2);
        let type = 'unknown';
        let shape = '';
        if (typeField) {
            const t = P.readFields(bytes, typeField.start, typeField.end, budget);
            const tensor = P.firstOf(t, 1);
            if (tensor) {
                const tf = P.readFields(bytes, tensor.start, tensor.end, budget);
                type = typeName(P.intOf(tf, 1, 0));
                shape = shapeText(bytes, P.firstOf(tf, 2), budget);
            } else if (P.firstOf(t, 4)) type = 'sequence';
            else if (P.firstOf(t, 5)) type = 'map';
            else if (P.firstOf(t, 9)) type = 'optional';
            else if (P.firstOf(t, 8)) type = 'sparse tensor';
        }
        return { name, type, shape };
    }

    function describeOnnx(bytes) {
        const budget = P.createBudget();
        let model;
        try {
            model = P.readFields(bytes, 0, bytes.length, budget);
        } catch (err) {
            if (err instanceof B.MlParseError) throw new B.MlParseError('This is not a readable ONNX file (' + err.message + ')');
            throw err;
        }
        const graphField = P.firstOf(model, 7);
        if (!graphField) throw new B.MlParseError('This does not look like an ONNX model: it has no graph.');
        const warnings = [];
        const irVersion = P.intOf(model, 1, null);
        const producer = P.textOf(bytes, P.firstOf(model, 2), 120);
        const producerVersion = P.textOf(bytes, P.firstOf(model, 3), 80);
        const domain = P.textOf(bytes, P.firstOf(model, 4), 120);
        const modelVersion = P.intOf(model, 5, null);
        const doc = P.textOf(bytes, P.firstOf(model, 6), 400);

        const opsets = P.allOf(model, 8).slice(0, 64).map((o) => {
            const f = P.readFields(bytes, o.start, o.end, budget);
            return [P.textOf(bytes, P.firstOf(f, 1), 80) || 'ai.onnx', String(P.intOf(f, 2, 0))];
        });
        const metadata = P.allOf(model, 14).slice(0, B.LIMITS.keyValues).map((m) => {
            const f = P.readFields(bytes, m.start, m.end, budget);
            return [P.textOf(bytes, P.firstOf(f, 1), 120), P.textOf(bytes, P.firstOf(f, 2), 400)];
        });

        const graph = P.readFields(bytes, graphField.start, graphField.end, budget);
        const graphName = P.textOf(bytes, P.firstOf(graph, 2), 160);

        const opCounts = new Map();
        let nodes = 0;
        for (const n of P.allOf(graph, 1)) {
            if (++nodes > MAX_NODES) { warnings.push({ level: 'info', text: 'The graph has more than ' + MAX_NODES.toLocaleString('en-US') + ' nodes; operator counts stop there.' }); break; }
            const f = P.readFields(bytes, n.start, n.end, budget);
            const op = P.textOf(bytes, P.firstOf(f, 4), 80) || '(unnamed)';
            const dom = P.textOf(bytes, P.firstOf(f, 7), 80);
            const key = (dom && dom !== 'ai.onnx' ? dom + '::' : '') + op;
            opCounts.set(key, (opCounts.get(key) || 0) + 1);
        }

        const initializers = [];
        const initNames = new Set();
        let params = 0;
        let weightBytes = 0;
        let external = 0;
        let initCount = 0;
        for (const t of P.allOf(graph, 5)) {
            initCount++;
            if (initCount > B.LIMITS.scanItems) { warnings.push({ level: 'info', text: 'More than ' + B.LIMITS.scanItems.toLocaleString('en-US') + ' initializers; the rest are not counted.' }); break; }
            const f = P.readFields(bytes, t.start, t.end, budget);
            const dims = P.intsOf(bytes, f, 1, budget);
            const type = typeName(P.intOf(f, 2, 0));
            const name = P.textOf(bytes, P.firstOf(f, 8), 200);
            const elements = B.product(dims);
            const isExternal = P.intOf(f, 14, 0) === 1;
            if (isExternal) external++;
            const per = TYPE_BYTES[type];
            const size = elements !== null && per !== undefined ? elements * per : null;
            if (elements !== null) params += elements;
            if (size !== null) weightBytes += size;
            initNames.add(name);
            if (initializers.length < B.LIMITS.rows) initializers.push([name, type, '[' + dims.join(', ') + ']', elements === null ? '' : elements.toLocaleString('en-US'), size === null ? '' : B.formatBytes(size) + (isExternal ? ' (external file)' : '')]);
        }
        if (external) warnings.push({ level: 'info', text: external + ' initializer(s) keep their weights in separate files next to the model; those files are not read.' });

        const inputsAll = P.allOf(graph, 11).slice(0, B.LIMITS.rows).map((v) => valueInfo(bytes, v, budget));
        const inputs = inputsAll.filter((v) => !initNames.has(v.name));
        const outputs = P.allOf(graph, 12).slice(0, B.LIMITS.rows).map((v) => valueInfo(bytes, v, budget));

        const summary = [['Format', 'ONNX model']];
        if (irVersion !== null) summary.push(['IR version', String(irVersion)]);
        if (opsets.length) summary.push(['Opset', opsets.map((o) => (o[0] === 'ai.onnx' || o[0] === '' ? 'ai.onnx' : o[0]) + ' ' + o[1]).join(', ')]);
        if (producer) summary.push(['Producer', producer + (producerVersion ? ' ' + producerVersion : '')]);
        if (domain) summary.push(['Domain', domain]);
        if (modelVersion !== null) summary.push(['Model version', String(modelVersion)]);
        if (graphName) summary.push(['Graph name', graphName]);
        if (doc) summary.push(['Description', doc]);
        summary.push(['Nodes', nodes.toLocaleString('en-US')], ['Distinct operators', String(opCounts.size)], ['Inputs', String(inputs.length)], ['Outputs', String(outputs.length)], ['Initializers (weights)', initCount.toLocaleString('en-US')]);
        if (initCount) summary.push(['Parameters', params.toLocaleString('en-US') + ' (' + B.formatCount(params) + ')'], ['Weight size', B.formatBytes(weightBytes)]);
        summary.push(['File size', B.formatBytes(bytes.length)]);

        const sections = [];
        const io = (v) => [v.name, v.type, v.shape];
        sections.push({ title: 'Inputs', note: '', columns: ['Name', 'Type', 'Shape'], rows: inputs.map(io) });
        sections.push({ title: 'Outputs', note: '', columns: ['Name', 'Type', 'Shape'], rows: outputs.map(io) });
        sections.push({ title: 'Operators', note: 'Counts cover the main graph only; operators inside nested sub-graphs and model functions are not counted.', columns: ['Operator', 'Count'], rows: Array.from(opCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, B.LIMITS.rows).map(([k, v]) => [k, String(v)]) });
        if (opsets.length > 1) sections.push({ title: 'Opset imports', note: '', columns: ['Domain', 'Version'], rows: opsets });
        if (initializers.length) sections.push({ title: 'Initializers', note: initCount > initializers.length ? 'Only the first ' + initializers.length + ' of ' + initCount + ' initializers are listed.' : '', filter: true, columns: ['Name', 'Type', 'Shape', 'Parameters', 'Size'], rows: initializers });
        if (metadata.length) sections.push({ title: 'Metadata', note: '', columns: ['Key', 'Value'], rows: metadata });
        return { format: 'ONNX', summary, sections, warnings };
    }

    return { describeOnnx };
});
