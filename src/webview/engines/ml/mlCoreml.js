/* Core ML model files (.mlmodel, a protobuf Model message). Reads the specification version, the model type, the
 * description (inputs, outputs, author, licence, user metadata) and, for neural networks, the layer count. Weights and
 * layer details are not decoded. Compiled models (.mlmodelc) and packages (.mlpackage) are folders and not supported.
 * Classic script (window.UVMlCoreml) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'), require('./mlProto.js'));
    else root.UVMlCoreml = factory(root.UVMlBytes, root.UVMlProto);
})(typeof self !== 'undefined' ? self : this, function (B, P) {
    'use strict';

    const MODEL_TYPES = {
        200: 'Pipeline classifier', 201: 'Pipeline regressor', 202: 'Pipeline', 300: 'Generalized linear regressor', 301: 'Support vector regressor', 302: 'Tree ensemble regressor',
        303: 'Neural network regressor', 304: 'Bayesian probit regressor', 400: 'Generalized linear classifier', 401: 'Support vector classifier', 402: 'Tree ensemble classifier',
        403: 'Neural network classifier', 404: 'k-nearest neighbors classifier', 500: 'Neural network', 501: 'Item similarity recommender', 502: 'ML program', 555: 'Custom model',
        556: 'Linked model', 560: 'Class confidence thresholding', 600: 'One-hot encoder', 601: 'Imputer', 602: 'Feature vectorizer', 603: 'Dictionary vectorizer', 604: 'Scaler',
        606: 'Categorical mapping', 607: 'Normalizer', 609: 'Array feature extractor', 610: 'Non-maximum suppression', 900: 'Identity', 2000: 'Text classifier', 2001: 'Word tagger',
        2002: 'Vision feature print', 2003: 'Sound analysis preprocessing', 2004: 'Gazetteer', 2005: 'Word embedding', 2006: 'Audio feature print', 3000: 'Serialized model',
    };
    const ARRAY_TYPES = { 65568: 'float32', 65600: 'float64', 65552: 'float16', 131104: 'int32' };
    const COLOR_SPACES = { 10: 'grayscale', 20: 'RGB', 30: 'BGR' };
    const NN_TYPES = new Set([303, 403, 500]);

    function featureType(bytes, field, budget) {
        if (!field) return 'unknown';
        const t = P.readFields(bytes, field.start, field.end, budget);
        const optional = P.intOf(t, 1000, 0) ? ' (optional)' : '';
        for (const f of t) {
            if (f.wire !== 2) continue;
            if (f.num === 1) return 'int64' + optional;
            if (f.num === 2) return 'double' + optional;
            if (f.num === 3) return 'string' + optional;
            if (f.num === 4) {
                const i = P.readFields(bytes, f.start, f.end, budget);
                return 'image ' + P.intOf(i, 2, '?') + ' x ' + P.intOf(i, 1, '?') + ' ' + (COLOR_SPACES[P.intOf(i, 3, 0)] || 'color space ' + P.intOf(i, 3, 0)) + optional;
            }
            if (f.num === 5) {
                const m = P.readFields(bytes, f.start, f.end, budget);
                const shape = P.intsOf(bytes, m, 1, budget);
                return 'array ' + (ARRAY_TYPES[P.intOf(m, 2, 0)] || 'unknown type') + ' [' + shape.join(', ') + ']' + optional;
            }
            if (f.num === 6) return 'dictionary' + optional;
            if (f.num === 7) return 'sequence' + optional;
            if (f.num === 8) return 'state' + optional;
        }
        return 'unknown';
    }

    function features(bytes, fields, budget) {
        return fields.slice(0, B.LIMITS.rows).map((x) => {
            const f = P.readFields(bytes, x.start, x.end, budget);
            return [P.textOf(bytes, P.firstOf(f, 1), 200), featureType(bytes, P.firstOf(f, 3), budget), P.textOf(bytes, P.firstOf(f, 2), 300)];
        });
    }

    function describeCoreml(bytes) {
        const budget = P.createBudget();
        let model;
        try {
            model = P.readFields(bytes, 0, bytes.length, budget);
        } catch (err) {
            if (err instanceof B.MlParseError) throw new B.MlParseError('This is not a readable Core ML model (' + err.message + ')');
            throw err;
        }
        const specField = P.firstOf(model, 1);
        const descField = P.firstOf(model, 2);
        if (!specField || !descField) throw new B.MlParseError('This does not look like a Core ML model: the specification version or description is missing.');
        const warnings = [];
        const typeField = model.find((f) => f.wire === 2 && MODEL_TYPES[f.num] !== undefined);
        const desc = P.readFields(bytes, descField.start, descField.end, budget);
        const metaField = P.firstOf(desc, 100);
        const meta = metaField ? P.readFields(bytes, metaField.start, metaField.end, budget) : [];
        const userDefined = P.allOf(meta, 100).slice(0, B.LIMITS.keyValues).map((e) => {
            const f = P.readFields(bytes, e.start, e.end, budget);
            return [P.textOf(bytes, P.firstOf(f, 1), 120), P.textOf(bytes, P.firstOf(f, 2), 400)];
        });
        const summary = [['Format', 'Core ML model'], ['Specification version', String(specField.value)]];
        summary.push(['Model type', typeField ? MODEL_TYPES[typeField.num] : 'not recognised']);
        if (typeField && NN_TYPES.has(typeField.num)) {
            const nn = P.readFields(bytes, typeField.start, typeField.end, budget);
            summary.push(['Layers', P.allOf(nn, 1).length.toLocaleString('en-US')]);
        }
        if (P.intOf(model, 10, 0)) summary.push(['Updatable', 'yes']);
        const short = P.textOf(bytes, P.firstOf(meta, 1), 400);
        const author = P.textOf(bytes, P.firstOf(meta, 3), 200);
        const license = P.textOf(bytes, P.firstOf(meta, 4), 300);
        const version = P.textOf(bytes, P.firstOf(meta, 2), 100);
        if (short) summary.push(['Description', short]);
        if (author) summary.push(['Author', author]);
        if (license) summary.push(['License', license]);
        if (version) summary.push(['Version', version]);
        const predicted = P.textOf(bytes, P.firstOf(desc, 11), 120);
        if (predicted) summary.push(['Predicted feature', predicted]);
        summary.push(['File size', B.formatBytes(bytes.length)]);
        if (typeField && typeField.num === 502) warnings.push({ level: 'info', text: 'This is an ML program model. Its weights are usually stored next to it in a package, and its operations are not decoded.' });

        const sections = [
            { title: 'Inputs', note: '', columns: ['Name', 'Type', 'Description'], rows: features(bytes, P.allOf(desc, 1), budget) },
            { title: 'Outputs', note: '', columns: ['Name', 'Type', 'Description'], rows: features(bytes, P.allOf(desc, 10), budget) },
        ];
        if (userDefined.length) sections.push({ title: 'Metadata', note: '', columns: ['Key', 'Value'], rows: userDefined });
        sections.push({ title: 'Not decoded', note: 'Layer definitions, weights and model parameters are not read. Only the model type and description are shown.', columns: [], rows: [] });
        return { format: 'Core ML', summary, sections, warnings };
    }

    return { describeCoreml };
});
