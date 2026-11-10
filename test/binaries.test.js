import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const A = require('../src/webview/engines/binaries/binAnalyze.js');
const I = require('../src/webview/engines/binaries/binInspect.js');
const U = require('../src/webview/engines/binaries/binUtil.js');
const Archive = require('../src/webview/engines/binaries/binArchive.js');
const Pyc = require('../src/webview/engines/binaries/binPyc.js');
const Jvm = require('../src/webview/engines/binaries/binJvm.js');

const load = (name) => new Uint8Array(readFileSync(new URL('./fixtures/binaries/' + name, import.meta.url)));
const summary = (m, label) => (m.summary.find((s) => s[0] === label) || [])[1];
const table = (m, id) => m.tables.find((t) => t.id === id);

describe('detection and the extension list', () => {
    it('lists every extension once', () => {
        expect(new Set(A.EXTENSIONS).size).toBe(A.EXTENSIONS.length);
        expect(A.EXTENSIONS).toContain('ap_');
        expect(A.GENERIC).toContain('keystream');
    });
    it('detects by content', () => {
        expect(A.detect(load('sample.exe'))).toBe('pe');
        expect(A.detect(load('shared32.elf'))).toBe('elf');
        expect(A.detect(load('sample.dylib'))).toBe('macho');
        expect(A.detect(load('sample.lib'))).toBe('ar');
        expect(A.detect(load('header-only.pdb'))).toBe('pdb');
        expect(A.detect(load('sample.class'))).toBe('class');
        expect(A.detect(load('sample.dex'))).toBe('dex');
        expect(A.detect(load('sample.wasm'))).toBe('wasm');
        expect(A.detect(load('demo314.pyc'))).toBe('pyc');
        expect(A.detect(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull();
    });
});

describe('PE', () => {
    const m = A.analyze(load('sample.exe'), 'exe').model;
    it('reads headers, sections and imports', () => {
        expect(summary(m, 'Machine')).toContain('x86');
        expect(summary(m, 'Subsystem')).toContain('console');
        expect(summary(m, 'Signature')).toBe('Not present');
        expect(table(m, 'sections').rows.map((r) => r[0])).toContain('.text');
        expect(table(m, 'imports').rows.some((r) => r[0] === 'KERNEL32.dll')).toBe(true);
    });
});

describe('ELF', () => {
    it('reads a shared object with libraries, symbols and a build id', () => {
        const m = A.analyze(load('shared32.elf'), 'so').model;
        expect(summary(m, 'Class')).toBe('32-bit');
        expect(summary(m, 'Needed libraries')).toContain('libc.so');
        expect(summary(m, 'Build ID')).toMatch(/^[0-9a-f]{40}$/);
        expect(table(m, 'dynsyms').total).toBeGreaterThan(5);
    });
    it('summarises a core file', () => {
        const m = A.analyze(load('sample.core'), 'core').model;
        expect(summary(m, 'Type')).toContain('core dump');
        expect(summary(m, 'Core: threads')).toBe('1');
    });
});

describe('Mach-O', () => {
    it('reads libraries, UUID and signature', () => {
        const m = A.analyze(load('sample.dylib'), 'dylib').model;
        expect(summary(m, 'CPU')).toBe('ARM64');
        expect(summary(m, 'UUID')).toMatch(/^[0-9A-F-]{36}$/);
        expect(summary(m, 'Code signature')).toContain('Present');
        expect(table(m, 'libs').rows.some((r) => r[1] === '/usr/lib/libSystem.B.dylib')).toBe(true);
    });
    it('reads a fat binary header', () => {
        const slice = load('sample.dylib');
        const fat = new Uint8Array(4096 + slice.length);
        const v = new DataView(fat.buffer);
        v.setUint32(0, 0xcafebabe); v.setUint32(4, 1);
        v.setUint32(8, 0x0100000c); v.setUint32(12, 0); v.setUint32(16, 4096); v.setUint32(20, slice.length); v.setUint32(24, 12);
        fat.set(slice, 4096);
        const m = A.analyze(fat, 'dylib').model;
        expect(m.format).toContain('universal');
        expect(summary(m, 'Architectures')).toBe('ARM64');
        expect(summary(m, 'ARM64: UUID')).toMatch(/^[0-9A-F-]{36}$/);
    });
});

describe('archives and PDB', () => {
    it('lists members and symbols of an ar archive', () => {
        const m = A.analyze(load('sample.lib'), 'lib').model;
        expect(table(m, 'members').rows[0][0]).toBe('add.o');
        expect(table(m, 'symbols').rows[0][0]).toBe('_add');
    });
    it('reads an MSF header and says when no directory exists', () => {
        const m = A.analyze(load('header-only.pdb'), 'pdb').model;
        expect(summary(m, 'Block size')).toBe('4096 bytes');
        expect(m.notes.join(' ')).toContain('no stream directory');
    });
    it('builds and reads a one-stream MSF file', () => {
        const bs = 512;
        const f = new Uint8Array(bs * 5);
        const v = new DataView(f.buffer);
        f.set(Array.from('Microsoft C/C++ MSF 7.00\r\n\x1aDS\0\0\0', (c) => c.charCodeAt(0)), 0);
        v.setUint32(32, bs, true); v.setUint32(36, 1, true); v.setUint32(40, 5, true); v.setUint32(44, 12, true); v.setUint32(52, 2, true);
        v.setUint32(bs * 2, 3, true);
        v.setUint32(bs * 3, 1, true); v.setUint32(bs * 3 + 4, 28, true); v.setUint32(bs * 3 + 8, 4, true);
        v.setUint32(bs * 4, 20000101, true);
        const m = Archive.parsePdb(f);
        expect(summary(m, 'Streams')).toBe('1');
        expect(table(m, 'streams').rows[0][2]).toBe('28');
    });
});

describe('Java and DEX', () => {
    it('reads a class file', () => {
        const m = A.analyze(load('sample.class'), 'class').model;
        expect(summary(m, 'This class')).toBe('Hello');
        expect(table(m, 'methods').rows.map((r) => r[0])).toEqual(['<init>', 'main']);
        expect(table(m, 'methods').rows[1][1]).toBe('(java.lang.String[]) void');
        expect(summary(m, 'Class file version')).toContain('Java 25');
    });
    it('formats descriptors', () => {
        expect(Jvm.methodSignature('(I[[JLjava/lang/String;)Z')).toBe('(int, long[][], java.lang.String) boolean');
    });
    it('reads a dex file', () => {
        const m = A.analyze(load('sample.dex'), 'dex').model;
        expect(summary(m, 'Classes')).toBe('1');
        expect(table(m, 'classes').rows[0][0]).toContain('FocusLockApp$Companion');
    });
});

describe('WebAssembly', () => {
    it('lists imports, exports and types', () => {
        const m = A.analyze(load('sample.wasm'), 'wasm').model;
        expect(summary(m, 'Version')).toBe('1');
        expect(table(m, 'imports').total).toBe(4);
        expect(table(m, 'exports').total).toBe(3);
    });
});

describe('pyc', () => {
    it('maps the magic number and lists code objects', () => {
        expect(Pyc.versionOf(3627).text).toBe('Python 3.14');
        expect(Pyc.versionOf(3439).text).toBe('Python 3.10');
        expect(Pyc.versionOf(62211).text).toBe('Python 2.7');
        const m = A.analyze(load('demo314.pyc'), 'pyc').model;
        const names = table(m, 'code').rows.map((r) => r[1]);
        expect(names).toEqual(['<module>', 'Greeter', 'Greeter.__init__', 'Greeter.hello', 'make', 'make.<locals>.<lambda>']);
        expect(table(m, 'code').rows[2][3]).toBe('self, name, flag, args, kw');
    });
    it('reports a Python 2 file by version only', () => {
        const b = new Uint8Array(16);
        b.set([0x03, 0xf3, 0x0d, 0x0a]);
        const m = A.analyze(b, 'pyc').model;
        expect(summary(m, 'Python version')).toContain('2.7');
        expect(m.tables.length).toBe(0);
    });
});

describe('generic inspector', () => {
    it('identifies, measures and extracts strings', () => {
        const text = new TextEncoder().encode('hello world\u0000\u0001abc\u0000long enough string');
        const wide = new Uint8Array([0x77, 0, 0x69, 0, 0x64, 0, 0x65, 0, 0x21, 0]);
        const bytes = new Uint8Array(text.length + wide.length + 2);
        bytes.set(text); bytes.set(wide, text.length + 2);
        const out = I.analyze(bytes, 4);
        expect(out.strings.map((s) => s.text)).toEqual(['hello world', 'long enough string', 'wide!']);
        expect(out.strings[2].encoding).toBe('UTF-16');
        expect(I.identify(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('PNG image');
        expect(I.identify(new Uint8Array([0, 1, 2, 3]))).toBeNull();
    });
    it('measures entropy', () => {
        expect(U.entropy(new Uint8Array(1000))).toBe(0);
        const all = new Uint8Array(256).map((_, i) => i);
        expect(U.entropy(all)).toBeCloseTo(8, 5);
        expect(I.entropyBlocks(new Uint8Array(100000)).values.length).toBeLessThanOrEqual(256);
    });
});

describe('hostile input', () => {
    const files = ['sample.exe', 'shared32.elf', 'sample.dylib', 'sample.lib', 'header-only.pdb', 'sample.class', 'sample.dex', 'sample.wasm', 'demo314.pyc', 'sample.core'];
    it('never throws on any truncation', () => {
        for (const name of files) {
            const bytes = load(name);
            const step = Math.max(1, Math.floor(bytes.length / 150));
            for (let n = 0; n <= bytes.length; n += step) {
                expect(() => A.analyze(bytes.subarray(0, n), name.split('.').pop())).not.toThrow();
            }
        }
    });
    it('never throws when bytes are corrupted', () => {
        let seed = 12345;
        const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
        for (const name of files) {
            const base = load(name);
            for (let round = 0; round < 40; round++) {
                const copy = base.slice();
                for (let k = 0; k < 8; k++) copy[rnd() % copy.length] = rnd() & 255;
                expect(() => A.analyze(copy, 'bin')).not.toThrow();
            }
        }
    });
    it('turns a damaged file into a plain note', () => {
        const bad = load('sample.class').slice(0, 30);
        const r = A.analyze(bad, 'class');
        expect(r.model.notes.length).toBeGreaterThan(0);
    });
    it('does not run away on a marshal bomb', () => {
        const head = new Uint8Array(16);
        head.set([0x2b, 0x0e, 0x0d, 0x0a]);
        const body = new Uint8Array(200000).fill(0x28);
        body.set([0x28, 0xff, 0xff, 0xff, 0x7f], 0);
        const all = new Uint8Array(head.length + body.length);
        all.set(head); all.set(body, head.length);
        const m = A.analyze(all, 'pyc').model;
        expect(m.notes.join(' ')).toContain('stopped');
    });
});
