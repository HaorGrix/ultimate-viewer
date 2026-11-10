/* Report converters, part 5: the converter group for structured data exports, metadata reports and CAD/3D files. It picks the
 * module for a file type (UVReportArrays, UVReportModels, UVReportCad), lists the Convert menu items and wraps every result in the
 * contract of AGENT-RULES-W8: targetsFor(ext) and convert(ext, format, bytes) -> promise of { ok: true, ext, data, warnings } or
 * { ok: false, error: { code, message } }. It never rejects. Registers itself in window.UVConvertGroups.
 * Classic script (window.UVReportConvert) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./reportCore.js'), () => ({ arrays: require('./reportArrays.js'), models: require('./reportModels.js'), cad: require('./reportCad.js'), sqlite: require('./tableSqlite.js') }));
    } else {
        root.UVReportConvert = factory(root.UVReportCore, () => ({ arrays: root.UVReportArrays, models: root.UVReportModels, cad: root.UVReportCad, sqlite: root.UVTableSqlite }));
        (root.UVConvertGroups = root.UVConvertGroups || []).push({ global: 'UVReportConvert' });
    }
})(typeof self !== 'undefined' ? self : this, function (C, modules) {
    'use strict';

    const NUMPY = ['npy', 'npz'];
    const SCI = ['h5', 'hdf5', 'hdf', 'nc', 'netcdf', 'mat', 'fits'];
    const MODELS = ['safetensors', 'onnx', 'tflite', 'gguf', 'pt', 'pth', 'ckpt', 'pkl', 'mlmodel', 'duckdb', 'accdb', 'mdb', 'snap', 'so', 'dll', 'exe', 'elf', 'class', 'wasm', 'lib', 'core', 'dump', 'rsc', 'age', 'asc', 'p12', 'pfx', 'sha256'];
    const CAD_REPORTS = ['step', 'stp', 'iges', 'igs', 'dwg', 'fbx', 'usd', 'usda', 'usdz', 'sketch', 'xd', 'fig'];

    const REPORTS = [{ format: 'report-json', label: 'JSON report (.json)', ext: 'json' }, { format: 'report-text', label: 'text report (.txt)', ext: 'txt' }];

    /** Convert menu items for a file type. */
    function targetsFor(ext) {
        const e = String(ext || '').toLowerCase();
        if (NUMPY.includes(e)) return [{ format: 'csv', label: 'CSV (.csv)', ext: 'csv' }, { format: 'json', label: 'JSON (.json)', ext: 'json' }];
        if (e === 'msgpack' || e === 'pb' || e === 'torrent') return [{ format: 'json', label: 'JSON (.json)', ext: 'json' }];
        if (SCI.includes(e)) return [{ format: 'tree-json', label: 'JSON structure (.json)', ext: 'json' }, { format: 'tree-text', label: 'text outline (.txt)', ext: 'txt' }, { format: 'variables-csv', label: 'zip of CSV files, one per 1-D or 2-D variable (.zip)', ext: 'zip' }];
        if (e === 'mbtiles') return [{ format: 'tiles-zip', label: 'zip of PNG and JPEG tiles (.zip)', ext: 'zip' }];
        if (MODELS.includes(e) || CAD_REPORTS.includes(e)) return REPORTS.slice();
        if (e === 'dxf') return [{ format: 'svg', label: 'SVG drawing (.svg)', ext: 'svg' }];
        if (e === '3mf' || e === 'dae') return [{ format: 'stl', label: 'binary STL (.stl)', ext: 'stl' }, { format: 'obj', label: 'OBJ (.obj)', ext: 'obj' }, { format: 'glb', label: 'GLB (.glb)', ext: 'glb' }];
        return [];
    }

    async function run(ext, format, bytes) {
        const m = modules();
        if (!m.arrays || !m.models || !m.cad) C.fail('FileGrix was updated and this window still has the old version. Reload the window and try again.', 'stale-window');
        if (bytes.length > C.LIMITS.MAX_BYTES) C.fail('The file is larger than the ' + Math.round(C.LIMITS.MAX_BYTES / 1048576) + ' MB conversion limit.', 'too-large');
        if (NUMPY.includes(ext)) return m.arrays.convertNumpy(ext, format, bytes);
        if (ext === 'msgpack') return m.arrays.convertMsgpack(bytes);
        if (ext === 'pb') return m.arrays.convertWire(bytes);
        if (ext === 'torrent') return m.arrays.convertTorrent(bytes);
        if (SCI.includes(ext)) return m.arrays.convertSci(ext, format, bytes);
        if (ext === 'mbtiles') return m.arrays.convertMbtiles(bytes, m.sqlite);
        if (MODELS.includes(ext)) return m.models.convert(ext, format, bytes);
        return m.cad.convert(ext, format, bytes);
    }

    /** Converts the bytes. Never rejects. */
    async function convert(ext, format, bytes) {
        const e = String(ext || '').toLowerCase();
        try {
            if (!(bytes instanceof Uint8Array) || !bytes.length) C.fail('The file is empty.');
            if (!targetsFor(e).some((t) => t.format === format)) C.fail('Choose a different target format.', 'unsupported');
            const r = await run(e, format, bytes);
            return { ok: true, ext: r.ext, data: r.data, warnings: r.warnings };
        } catch (error) {
            if (error instanceof C.ReportError) return { ok: false, error: { code: error.code, message: error.message } };
            if (error instanceof RangeError) return { ok: false, error: { code: 'too-large', message: 'The file is too large to convert here.' } };
            return { ok: false, error: { code: 'internal', message: error instanceof Error && error.message ? error.message.slice(0, 300) : 'The conversion failed unexpectedly.' } };
        }
    }

    return { targetsFor, convert };
});
