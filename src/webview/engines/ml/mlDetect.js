/* Chooses the reader for a machine-learning file and returns its display model. The file extension picks the reader
 * first; the content is then checked, and a few known mix-ups are redirected (a .pt that is a zip, a .ckpt that is a
 * plain pickle, an .npz that is not a zip). Display model: { format, summary: [[label, value]], sections: [{ title,
 * note, columns, rows, filter?, pre? }], warnings: [{ level: 'critical' | 'warn' | 'info', text }] }. Throws
 * MlParseError when the file is not what its extension says. Classic script (window.UVMlDetect) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./mlBytes.js'), require('./mlZip.js'), require('./mlNumpy.js'), require('./mlSafetensors.js'), require('./mlGguf.js'), require('./mlOnnx.js'), require('./mlCoreml.js'), require('./mlTflite.js'), require('./mlPickle.js'), require('./mlPickleDescribe.js'));
    } else {
        root.UVMlDetect = factory(root.UVMlBytes, root.UVMlZip, root.UVMlNumpy, root.UVMlSafetensors, root.UVMlGguf, root.UVMlOnnx, root.UVMlCoreml, root.UVMlTflite, root.UVMlPickle, root.UVMlPickleDescribe);
    }
})(typeof self !== 'undefined' ? self : this, function (B, Z, Np, St, Gg, Ox, Cm, Tf, K, Pd) {
    'use strict';

    const EXTENSIONS = ['npy', 'npz', 'safetensors', 'gguf', 'onnx', 'tflite', 'mlmodel', 'pkl', 'pickle', 'joblib', 'pth', 'pt', 'ckpt'];
    const PICKLE_EXTENSIONS = new Set(['pkl', 'pickle', 'joblib', 'pth', 'pt', 'ckpt']);

    /** Scans the pickle inside a NumPy object array and adds its findings to the model. */
    function scanObjectArray(data, warnings, sections) {
        const scan = K.scan(data, 0);
        const parts = Pd.securityParts([scan]);
        for (const w of parts.warnings) if (w.level !== 'info') warnings.push(w);
        sections.push(...parts.sections);
    }

    async function analyze(ext, bytes, inflate) {
        const lower = String(ext).toLowerCase();
        if (!EXTENSIONS.includes(lower)) throw new B.MlParseError('This file type is not a machine-learning format the viewer knows.');
        if (!bytes || bytes.length === 0) throw new B.MlParseError('The file is empty.');
        if (lower === 'npy') return Np.describeNpy(bytes, scanObjectArray);
        if (lower === 'npz') {
            if (!Z.isZip(bytes)) {
                if (Np.isNpy(bytes)) return Np.describeNpy(bytes, scanObjectArray);
                throw new B.MlParseError('This is not a NumPy archive: a .npz file is a zip of .npy files.');
            }
            return Np.describeNpz(bytes, inflate);
        }
        if (lower === 'safetensors') return St.describeSafetensors(bytes);
        if (lower === 'gguf') return Gg.describeGguf(bytes);
        if (lower === 'onnx') return Ox.describeOnnx(bytes);
        if (lower === 'mlmodel') return Cm.describeCoreml(bytes);
        if (lower === 'tflite') return Tf.describeTflite(bytes);
        if (PICKLE_EXTENSIONS.has(lower)) {
            if (Z.isZip(bytes)) return Pd.describeTorchArchive(bytes, inflate, lower);
            if (Np.isNpy(bytes)) return Np.describeNpy(bytes, scanObjectArray);
            if (Gg.looksLikeGguf(bytes)) return Gg.describeGguf(bytes);
            return Pd.describePickle(bytes, lower);
        }
        throw new B.MlParseError('This file type is not supported.');
    }

    return { EXTENSIONS, analyze };
});
