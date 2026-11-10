/* Finds PyTorch tensors in the symbolic value built by mlPickle.js. A saved state dict is an ordered dictionary whose
 * values are calls to torch._utils._rebuild_tensor_v2(storage, offset, size, stride, ...); the shape, storage type and
 * location are read from those call arguments as plain data. Nothing is imported or run. Classic script (window.UVMlTorch)
 * and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'));
    else root.UVMlTorch = factory(root.UVMlBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const STORAGE = {
        DoubleStorage: ['float64', 8], FloatStorage: ['float32', 4], HalfStorage: ['float16', 2], BFloat16Storage: ['bfloat16', 2], LongStorage: ['int64', 8], IntStorage: ['int32', 4],
        ShortStorage: ['int16', 2], CharStorage: ['int8', 1], ByteStorage: ['uint8', 1], BoolStorage: ['bool', 1], ComplexFloatStorage: ['complex64', 8], ComplexDoubleStorage: ['complex128', 16],
        UntypedStorage: ['bytes', 1],
    };
    const MAX_DEPTH = 5;

    const isTensorFn = (fn) => fn && fn.t === 'global' && /^_rebuild_(tensor|parameter|qtensor|sparse_tensor|meta_tensor_no_storage|wrapper_subclass)/.test(fn.name);

    function ints(tuple) {
        if (!tuple || tuple.t !== 'tuple') return null;
        const out = [];
        for (const v of tuple.items.slice(0, 32)) {
            if (v.t !== 'int') return null;
            out.push(v.v);
        }
        return out;
    }

    /** { dtype, shape, location } for a tensor call, or null when the call is not a recognisable tensor. */
    function tensorInfo(value, depth) {
        if (!value || value.t !== 'call' || !isTensorFn(value.fn) || !value.args || value.args.t !== 'tuple') return null;
        const args = value.args.items;
        if (value.fn.name.startsWith('_rebuild_parameter')) return depth < 4 ? tensorInfo(args[0], depth + 1) : null;
        const storage = args[0];
        const pid = storage && storage.t === 'persid' && storage.pid && storage.pid.t === 'tuple' ? storage.pid.items : null;
        let dtype = 'unknown';
        let location = '';
        let numel = null;
        if (pid && pid.length >= 5) {
            const cls = pid[1];
            const clsName = cls.t === 'global' ? cls.name : cls.t === 'call' && cls.fn && cls.fn.t === 'global' ? cls.fn.name : '';
            dtype = STORAGE[clsName] ? STORAGE[clsName][0] : clsName || 'unknown';
            location = pid[3].t === 'str' ? pid[3].v : '';
            numel = pid[4].t === 'int' ? pid[4].v : null;
        }
        const shape = ints(args[2]);
        if (!shape) return null;
        return { dtype, shape, location, numel };
    }

    function pairsOf(value) {
        return value && Array.isArray(value.items) && (value.t === 'dict' || value.t === 'call') && value.items.every((p) => Array.isArray(p) && p.length === 2) ? value.items : null;
    }

    /** Collects up to a capped number of tensors; `section` is the dictionary path they were found under. */
    function collectTensors(root) {
        const tensors = [];
        let total = 0;
        let params = 0;
        let bytes = 0;
        const seen = new Set();

        const visit = (value, path, depth) => {
            if (!value || seen.has(value) || depth > MAX_DEPTH || total >= B.LIMITS.scanItems) return;
            seen.add(value);
            const pairs = pairsOf(value) || (value.t === 'call' && value.state ? pairsOf(value.state) : null);
            if (!pairs) return;
            for (const [k, v] of pairs) {
                const key = k.t === 'str' ? k.v : k.t === 'int' ? String(k.v) : '?';
                const info = tensorInfo(v, 0);
                if (info) {
                    total++;
                    const n = B.product(info.shape);
                    if (n !== null) {
                        params += n;
                        const per = Object.values(STORAGE).find((s) => s[0] === info.dtype);
                        if (per) bytes += n * per[1];
                    }
                    if (tensors.length < B.LIMITS.rows) tensors.push({ section: path, name: key, dtype: info.dtype, shape: info.shape, elements: n, location: info.location });
                } else {
                    visit(v, path ? path + '.' + key : key, depth + 1);
                }
            }
        };
        const single = tensorInfo(root, 0);
        if (single) {
            const n = B.product(single.shape);
            total = 1;
            params = n || 0;
            tensors.push({ section: '', name: '(the saved tensor)', dtype: single.dtype, shape: single.shape, elements: n, location: single.location });
        } else {
            visit(root, '', 0);
        }
        return { tensors, total, params, bytes };
    }

    /** A one-line description of a symbolic value for the "contents" list. */
    function describeValue(v) {
        if (!v) return 'unknown';
        switch (v.t) {
            case 'str': return 'text';
            case 'int': return 'integer';
            case 'float': return 'number';
            case 'bool': return 'boolean';
            case 'none': return 'None';
            case 'bytes': return 'bytes (' + B.formatBytes(v.n) + ')';
            case 'tuple': return 'tuple of ' + v.items.length;
            case 'list': return 'list of ' + v.items.length;
            case 'set': return 'set of ' + v.items.length;
            case 'dict': return 'dictionary of ' + v.items.length;
            case 'global': return 'reference to ' + B.clean(v.module + '.' + v.name, 120);
            case 'persid': return 'external storage reference';
            case 'call': {
                if (tensorInfo(v, 0)) return 'tensor';
                const fn = v.fn && v.fn.t === 'global' ? v.fn.module + '.' + v.fn.name : 'unknown';
                return 'object ' + B.clean(fn, 120);
            }
            default: return 'unknown';
        }
    }

    /** Rows [key, kind] for the top-level value: dictionary entries, or the state of a rebuilt object. */
    function contentsOf(root) {
        const pairs = pairsOf(root) || (root && root.t === 'call' && root.state ? pairsOf(root.state) : null);
        if (!pairs) return [];
        return pairs.slice(0, 500).map(([k, v]) => [k.t === 'str' ? B.clean(k.v, 160) : k.t === 'int' ? String(k.v) : '?', describeValue(v)]);
    }

    return { tensorInfo, collectTensors, describeValue, contentsOf };
});
