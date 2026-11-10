/* A pickle opcode walker. It reads the opcode stream of a Python pickle (protocols 0 to 5) and builds a SYMBOLIC picture
 * of what the pickle would construct: strings, numbers, containers, and "call" nodes recording that a class or function
 * would be called with some arguments. It NEVER imports a module, calls anything, or evaluates anything: every class
 * and function is only a name. It reports every module and class the pickle references, flags names that can run
 * commands, and returns the final top-of-stack value for the callers that list tensors. Opcode, stack, memo and item
 * counts are all capped. Classic script (window.UVMlPickle) and CommonJS. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./mlBytes.js'));
    else root.UVMlPickle = factory(root.UVMlBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_ITEMS = 200000;
    const MAX_MEMO = 1000000;
    const MAX_LINE = 4096;
    const MAX_FINDINGS = 50;

    // Module roots whose use from a pickle runs commands, loads code, or reads and writes files.
    const CRITICAL_ROOTS = new Set(['os', 'posix', 'nt', 'subprocess', 'pty', 'popen2', 'commands', 'runpy', 'code', 'codeop', 'ctypes', '_ctypes', 'webbrowser', 'pdb', 'bdb', 'timeit', 'cProfile', 'profile', 'multiprocessing', 'importlib', 'imp', 'pkgutil', 'zipimport', 'marshal', 'pickle', '_pickle', 'cPickle', 'dill', 'cloudpickle', 'shelve', 'pip', 'setuptools', 'distutils', 'asyncio']);
    const WARN_ROOTS = new Set(['sys', 'socket', 'ssl', 'urllib', 'urllib2', 'urllib3', 'http', 'httplib', 'requests', 'ftplib', 'smtplib', 'telnetlib', 'xmlrpc', 'shutil', 'tempfile', 'pathlib', 'glob', 'fileinput', 'base64', 'binascii', 'signal', 'getpass']);
    const CRITICAL_BUILTINS = new Set(['eval', 'exec', 'compile', 'open', '__import__', 'input', 'breakpoint', 'execfile', 'file', 'reload', 'getattr', 'setattr', 'delattr', 'globals', 'locals', 'vars']);
    const WARN_NAMES = new Set(['_codecs.decode', 'codecs.decode', 'io.open', 'platform.popen', 'torch.hub.load', 'torch.load', 'torch.jit.load']);

    /** 'critical', 'warn' or '' (no flag) for a referenced global. */
    function classify(module, name) {
        const root = String(module).split('.')[0];
        const full = module + '.' + name;
        if (module === 'builtins' || module === '__builtin__') return CRITICAL_BUILTINS.has(name) ? 'critical' : '';
        if (CRITICAL_ROOTS.has(root)) return 'critical';
        if (full === 'numpy.testing._private.utils.runstring') return 'critical';
        if (WARN_ROOTS.has(root) || WARN_NAMES.has(full)) return 'warn';
        return '';
    }

    class Halt extends Error {}

    const OTHER = Object.freeze({ t: 'other' });
    const NONE = Object.freeze({ t: 'none' });

    function limitItems(items) {
        return items.length > MAX_ITEMS ? items.slice(0, MAX_ITEMS) : items;
    }

    /**
     * Walks the pickle stream in bytes[start, ...) up to its STOP opcode.
     * Returns { protocol, ops, endPos, stopped, error, root, globals, findings, calls, unresolved, truncated }.
     */
    function scan(bytes, start) {
        const c = new B.Cursor(bytes, start || 0);
        const stack = [];
        const marks = [];
        const memo = new Map();
        let memoNext = 0;
        const globals = new Map();
        const findings = [];
        let protocol = 0;
        let ops = 0;
        let calls = 0;
        let unresolved = 0;
        let stopped = false;
        let error;
        let root = null;

        const halt = (message) => { throw new Halt(message); };
        const push = (v) => {
            if (stack.length >= B.LIMITS.pickleStack) halt('the pickle builds a stack larger than ' + B.LIMITS.pickleStack.toLocaleString('en-US') + ' items');
            stack.push(v);
        };
        const pop = () => {
            if (!stack.length) halt('the stream pops from an empty stack, so it is not a valid pickle');
            return stack.pop();
        };
        const top = () => {
            if (!stack.length) halt('the stream uses an empty stack, so it is not a valid pickle');
            return stack[stack.length - 1];
        };
        const popMark = () => {
            if (!marks.length) halt('the stream closes a group that was never opened');
            const at = marks.pop();
            if (at > stack.length) halt('the stream has an inconsistent group marker');
            return stack.splice(at, stack.length - at);
        };
        const line = () => {
            const from = c.pos;
            const limit = Math.min(c.end, from + MAX_LINE);
            let i = from;
            while (i < limit && bytes[i] !== 0x0a) i++;
            if (i >= limit) halt('a text line in the stream is unterminated or too long');
            c.pos = i + 1;
            return B.clean(B.utf8(bytes, from, i), 200).replace(/\r$/, '');
        };
        const str = (n) => {
            if (n > c.remaining()) halt('a string runs past the end of the data');
            return { t: 'str', v: c.text(n, 300), n };
        };
        const blob = (n) => {
            if (n > c.remaining()) halt('a byte string runs past the end of the data');
            c.skip(n);
            return { t: 'bytes', n };
        };
        const record = (module, name, called) => {
            const key = module + ' ' + name;
            const g = globals.get(key) || { module, name, count: 0, called: 0, level: classify(module, name) };
            g.count++;
            if (called) g.called++;
            globals.set(key, g);
            return g;
        };
        const makeGlobal = (module, name) => {
            record(module, name, false);
            return { t: 'global', module, name };
        };
        const call = (fn, args, extra) => {
            calls++;
            if (fn && fn.t === 'global') {
                const g = record(fn.module, fn.name, true);
                if (g.level === 'critical' && findings.length < MAX_FINDINGS) {
                    const arg = args && args.t === 'tuple' ? args.items.find((a) => a.t === 'str') : null;
                    findings.push({ call: fn.module + '.' + fn.name, argument: arg ? B.clean(arg.v, 160) : '' });
                }
            }
            return Object.assign({ t: 'call', fn, args }, extra || {});
        };
        const getMemo = (index) => {
            const v = memo.get(index);
            if (v === undefined) halt('the stream reads memo slot ' + index + ' before it is written');
            return v;
        };
        const setMemo = (index, v) => {
            if (memo.size >= MAX_MEMO && !memo.has(index)) halt('the pickle uses more than ' + MAX_MEMO.toLocaleString('en-US') + ' memo slots');
            memo.set(index, v);
        };
        const addPairs = (target, items) => {
            if (!target.items) target.items = [];
            for (let i = 0; i + 1 < items.length; i += 2) if (target.items.length < MAX_ITEMS) target.items.push([items[i], items[i + 1]]);
        };
        const addAll = (target, items) => {
            if (!target.items) target.items = [];
            for (const v of items) if (target.items.length < MAX_ITEMS) target.items.push(v);
        };
        const container = (kind) => ({ t: kind, items: [] });
        const intBlob = (n) => { c.skip(n); return { t: 'int', v: 0 }; };

        try {
            for (;;) {
                if (++ops > B.LIMITS.pickleOps) halt('the stream has more than ' + B.LIMITS.pickleOps.toLocaleString('en-US') + ' opcodes');
                const op = c.u8();
                switch (op) {
                    case 0x28: marks.push(stack.length); break; // MARK
                    case 0x2e: stopped = true; root = stack.length ? stack[stack.length - 1] : null; throw new Halt(''); // STOP
                    case 0x30: pop(); break; // POP
                    case 0x31: popMark(); break; // POP_MARK
                    case 0x32: push(top()); break; // DUP
                    case 0x46: line(); push({ t: 'float' }); break; // FLOAT
                    case 0x49: { const s = line(); push(s === '00' ? { t: 'bool', v: false } : s === '01' ? { t: 'bool', v: true } : { t: 'int', v: Number(s) || 0 }); break; } // INT
                    case 0x4c: line(); push({ t: 'int', v: 0 }); break; // LONG
                    case 0x4a: push({ t: 'int', v: c.i32() }); break; // BININT
                    case 0x4b: push({ t: 'int', v: c.u8() }); break; // BININT1
                    case 0x4d: push({ t: 'int', v: c.u16() }); break; // BININT2
                    case 0x4e: push(NONE); break; // NONE
                    case 0x88: push({ t: 'bool', v: true }); break;
                    case 0x89: push({ t: 'bool', v: false }); break;
                    case 0x47: c.skip(8); push({ t: 'float' }); break; // BINFLOAT
                    case 0x50: line(); push(OTHER); break; // PERSID
                    case 0x51: push({ t: 'persid', pid: pop() }); break; // BINPERSID
                    case 0x52: { const args = pop(); const fn = pop(); push(call(fn, args)); break; } // REDUCE
                    case 0x53: { const s = line(); push({ t: 'str', v: s.replace(/^['"]|['"]$/g, ''), n: s.length }); break; } // STRING
                    case 0x54: push(str(c.u32())); break; // BINSTRING
                    case 0x55: push(str(c.u8())); break; // SHORT_BINSTRING
                    case 0x56: { const s = line(); push({ t: 'str', v: s, n: s.length }); break; } // UNICODE
                    case 0x58: push(str(c.u32())); break; // BINUNICODE
                    case 0x8c: push(str(c.u8())); break; // SHORT_BINUNICODE
                    case 0x8d: push(str(c.u64())); break; // BINUNICODE8
                    case 0x42: push(blob(c.u32())); break; // BINBYTES
                    case 0x43: push(blob(c.u8())); break; // SHORT_BINBYTES
                    case 0x8e: push(blob(c.u64())); break; // BINBYTES8
                    case 0x96: push(blob(c.u64())); break; // BYTEARRAY8
                    case 0x61: { const v = pop(); const l = top(); if (l.items) { if (l.items.length < MAX_ITEMS) l.items.push(v); } break; } // APPEND
                    case 0x62: { const state = pop(); const obj = top(); if (obj.t === 'call' || obj.t === 'dict' || obj.t === 'list') obj.state = state; break; } // BUILD
                    case 0x63: { const module = line(); const name = line(); push(makeGlobal(module, name)); break; } // GLOBAL
                    case 0x64: { const items = limitItems(popMark()); const d = container('dict'); addPairs(d, items); push(d); break; } // DICT
                    case 0x7d: push(container('dict')); break; // EMPTY_DICT
                    case 0x65: { addAll(top(), popMark()); break; } // APPENDS
                    case 0x67: push(getMemo(Number(line()))); break; // GET
                    case 0x68: push(getMemo(c.u8())); break; // BINGET
                    case 0x6a: push(getMemo(c.u32())); break; // LONG_BINGET
                    case 0x69: { const items = popMark(); const module = line(); const name = line(); push(call(makeGlobal(module, name), { t: 'tuple', items })); break; } // INST
                    case 0x6c: { const l = container('list'); addAll(l, limitItems(popMark())); push(l); break; } // LIST
                    case 0x5d: push(container('list')); break; // EMPTY_LIST
                    case 0x6f: { const items = popMark(); if (!items.length) halt('an OBJ opcode has no class'); push(call(items[0], { t: 'tuple', items: items.slice(1) })); break; } // OBJ
                    case 0x70: setMemo(Number(line()), top()); break; // PUT
                    case 0x71: setMemo(c.u8(), top()); break; // BINPUT
                    case 0x72: setMemo(c.u32(), top()); break; // LONG_BINPUT
                    case 0x73: { const v = pop(); const k = pop(); const d = top(); addPairs(d, [k, v]); break; } // SETITEM
                    case 0x74: push({ t: 'tuple', items: limitItems(popMark()) }); break; // TUPLE
                    case 0x29: push({ t: 'tuple', items: [] }); break; // EMPTY_TUPLE
                    case 0x75: { const items = popMark(); addPairs(top(), items); break; } // SETITEMS
                    case 0x80: protocol = c.u8(); if (protocol > 5) halt('pickle protocol ' + protocol + ' is not known'); break; // PROTO
                    case 0x81: { const args = pop(); const cls = pop(); push(call(cls, args, { viaNew: true })); break; } // NEWOBJ
                    case 0x82: c.skip(1); push(OTHER); unresolved++; break; // EXT1
                    case 0x83: c.skip(2); push(OTHER); unresolved++; break; // EXT2
                    case 0x84: c.skip(4); push(OTHER); unresolved++; break; // EXT4
                    case 0x85: { const a = pop(); push({ t: 'tuple', items: [a] }); break; }
                    case 0x86: { const b = pop(); const a = pop(); push({ t: 'tuple', items: [a, b] }); break; }
                    case 0x87: { const cc = pop(); const b = pop(); const a = pop(); push({ t: 'tuple', items: [a, b, cc] }); break; }
                    case 0x8a: push(intBlob(c.u8())); break; // LONG1
                    case 0x8b: push(intBlob(c.u32())); break; // LONG4
                    case 0x8f: push(container('set')); break; // EMPTY_SET
                    case 0x90: { const items = popMark(); addAll(top(), items); break; } // ADDITEMS
                    case 0x91: { const s = container('set'); addAll(s, limitItems(popMark())); push(s); break; } // FROZENSET
                    case 0x92: { pop(); const args = pop(); const cls = pop(); push(call(cls, args, { viaNew: true })); break; } // NEWOBJ_EX
                    case 0x93: { // STACK_GLOBAL
                        const name = pop();
                        const module = pop();
                        if (module.t === 'str' && name.t === 'str') push(makeGlobal(module.v, name.v));
                        else { unresolved++; push(OTHER); }
                        break;
                    }
                    case 0x94: setMemo(memoNext++, top()); break; // MEMOIZE
                    case 0x95: c.skip(8); break; // FRAME
                    case 0x97: push(OTHER); break; // NEXT_BUFFER
                    case 0x98: break; // READONLY_BUFFER
                    default: halt('unknown opcode 0x' + op.toString(16).padStart(2, '0') + ' at offset ' + (c.pos - 1));
                }
            }
        } catch (err) {
            if (err instanceof Halt) error = err.message;
            else if (err instanceof B.MlParseError) error = 'the data ends in the middle of an opcode';
            else throw err;
        }
        return { protocol, ops, endPos: c.pos, stopped, error: error || '', root, globals: Array.from(globals.values()), findings, calls, unresolved };
    }

    /** True when the first bytes look like the start of a pickle stream (not proof). */
    function looksLikePickle(bytes) {
        if (bytes.length < 2) return false;
        if (bytes[0] === 0x80) return bytes[1] >= 2 && bytes[1] <= 5;
        return [0x28, 0x5d, 0x7d, 0x63, 0x29, 0x4e, 0x49, 0x53, 0x56].includes(bytes[0]) && bytes[bytes.length - 1] === 0x2e;
    }

    /** Compression wrappers that hide a pickle (common for joblib): returns a name, or null. */
    function compressionOf(bytes) {
        if (bytes.length < 4) return null;
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gzip';
        if (bytes[0] === 0x78 && [0x01, 0x5e, 0x9c, 0xda].includes(bytes[1])) return 'zlib';
        if (bytes[0] === 0x42 && bytes[1] === 0x5a && bytes[2] === 0x68) return 'bzip2';
        if (bytes[0] === 0xfd && bytes[1] === 0x37 && bytes[2] === 0x7a && bytes[3] === 0x58) return 'xz';
        if (bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd) return 'zstd';
        if (bytes[0] === 0x04 && bytes[1] === 0x22 && bytes[2] === 0x4d && bytes[3] === 0x18) return 'lz4';
        return null;
    }

    return { scan, classify, looksLikePickle, compressionOf };
});
