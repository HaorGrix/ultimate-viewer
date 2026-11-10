import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { inflateRawSync, gzipSync } from 'node:zlib';
import path from 'node:path';

const require = createRequire(__filename);
const base = path.join(__dirname, '../src/webview/engines/ml/');
const B = require(base + 'mlBytes.js');
const Z = require(base + 'mlZip.js');
const Np = require(base + 'mlNumpy.js');
const St = require(base + 'mlSafetensors.js');
const Gg = require(base + 'mlGguf.js');
const Ox = require(base + 'mlOnnx.js');
const Cm = require(base + 'mlCoreml.js');
const Tf = require(base + 'mlTflite.js');
const K = require(base + 'mlPickle.js');
const D = require(base + 'mlDetect.js');
const F = require('./fixtures/ml/builders.cjs');

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(path.join(__dirname, 'fixtures/ml', name)));
const u8 = (b: Buffer): Uint8Array => new Uint8Array(b);
const inflate = async (bytes: Uint8Array, max: number): Promise<Uint8Array> => new Uint8Array(inflateRawSync(bytes).subarray(0, max));
const summaryOf = (m: { summary: string[][] }, key: string): string | undefined => (m.summary.find((r) => r[0] === key) || [])[1];
const section = (m: { sections: { title: string; rows: string[][] }[] }, title: string) => m.sections.find((s) => s.title === title);
const levels = (m: { warnings: { level: string }[] }): string[] => m.warnings.map((w) => w.level);

describe('text cleaning', () => {
    it('removes control and direction-override characters from file text', () => {
        expect(B.clean('a\u0000b\u202ec\nd')).toBe('a b c d');
        expect(B.clean('x'.repeat(500), 10)).toBe('xxxxxxxxxx...');
    });
});

describe('NumPy', () => {
    it('reads the header and previews the first values of a float array', () => {
        const m = Np.describeNpy(fixture('f32.npy'));
        expect(summaryOf(m, 'Shape')).toBe('(3, 4)');
        expect(summaryOf(m, 'Element type')).toBe('<f4');
        expect(summaryOf(m, 'Memory order')).toContain('row-major');
        expect(section(m, 'First values')!.rows.map((r) => r[1])).toEqual(Array.from({ length: 12 }, (_, i) => String(i)));
    });

    it('reports big endian, column-major order and skips the preview', () => {
        const m = Np.describeNpy(fixture('fortran.npy'));
        expect(summaryOf(m, 'Byte order')).toBe('big endian');
        expect(summaryOf(m, 'Memory order')).toContain('column-major');
        expect(section(m, 'First values')!.rows).toHaveLength(0);
    });

    it('flags an object array as a pickle and never decodes it', () => {
        const m = Np.describeNpy(fixture('object.npy'));
        expect(levels(m)).toContain('critical');
    });

    it('warns when the data is shorter than the header says', () => {
        const full = fixture('f32.npy');
        const m = Np.describeNpy(full.subarray(0, full.length - 8));
        expect(m.warnings.some((w: { text: string }) => /cut off/.test(w.text))).toBe(true);
    });

    it('rejects a header that is not a dictionary', () => {
        const bad = Buffer.concat([Buffer.from([0x93]), Buffer.from('NUMPY'), Buffer.from([1, 0, 6, 0]), Buffer.from('hello!')]);
        expect(() => Np.describeNpy(u8(bad))).toThrow(B.MlParseError);
    });

    it('lists a compressed npz without inflating whole arrays', async () => {
        const m = await Np.describeNpz(fixture('compressed.npz'), inflate);
        const rows = section(m, 'Arrays')!.rows;
        expect(rows.map((r: string[]) => r[0]).sort()).toEqual(['bias', 'weights']);
        const weights = rows.find((r: string[]) => r[0] === 'weights')!;
        expect(weights[1]).toBe('<f8');
        expect(weights[2]).toBe('(50, 40)');
        expect(weights[5]).toBe('deflate');
    });

    it('lists a stored npz, and says so when it cannot inflate', async () => {
        const stored = await Np.describeNpz(fixture('stored.npz'), null);
        expect(section(stored, 'Arrays')!.rows[0][2]).toBe('(2, 2)');
        const compressed = await Np.describeNpz(fixture('compressed.npz'), null);
        expect(section(compressed, 'Arrays')!.rows[0][6]).toMatch(/not read/);
    });
});

describe('zip reader', () => {
    it('lists entries and reads stored and deflated data', async () => {
        const archive = u8(F.zip([{ name: 'a.txt', data: 'hello' }, { name: 'b/c.txt', data: 'x'.repeat(500), deflate: true }]));
        const { entries } = Z.listZip(archive);
        expect(entries.map((e: { name: string }) => e.name)).toEqual(['a.txt', 'b/c.txt']);
        expect(Buffer.from(await Z.readEntry(archive, entries[0], 100, inflate)).toString()).toBe('hello');
        expect((await Z.readEntry(archive, entries[1], 10, inflate))!.length).toBe(10);
    });

    it('refuses a file with no end-of-archive record and a directory pointing outside the file', () => {
        expect(() => Z.listZip(u8(Buffer.from('PK\x03\x04 not really a zip')))).toThrow(B.MlParseError);
        const archive = Buffer.from(F.zip([{ name: 'a', data: 'b' }]));
        archive.writeUInt32LE(0xfffffff0, archive.length - 6);
        expect(() => Z.listZip(u8(archive))).toThrow(B.MlParseError);
    });
});

describe('safetensors', () => {
    const header = { __metadata__: { format: 'pt' }, a: { dtype: 'F32', shape: [2, 3], data_offsets: [0, 24] }, b: { dtype: 'I8', shape: [4], data_offsets: [24, 28] } };

    it('lists tensors, totals, and metadata', () => {
        const m = St.describeSafetensors(u8(F.safetensors(header, 28)));
        expect(summaryOf(m, 'Tensors')).toBe('2');
        expect(summaryOf(m, 'Parameters')).toContain('10');
        expect(section(m, 'Tensors')!.rows[0]).toEqual(['a', 'F32', '[2, 3]', '6', '0 to 24', '24 B']);
        expect(section(m, 'Metadata')!.rows).toEqual([['format', 'pt']]);
        expect(m.warnings).toHaveLength(0);
    });

    it('warns about offsets past the end, size mismatches and overlaps', () => {
        const bad = { a: { dtype: 'F32', shape: [2], data_offsets: [0, 100] }, b: { dtype: 'F32', shape: [2], data_offsets: [4, 8] } };
        const m = St.describeSafetensors(u8(F.safetensors(bad, 10)));
        const text = m.warnings.map((w: { text: string }) => w.text).join(' ');
        expect(text).toMatch(/past the end/);
        expect(text).toMatch(/does not match/);
        expect(text).toMatch(/overlap/);
    });

    it('rejects a header length larger than the file and a header that is not JSON', () => {
        const big = Buffer.concat([F.u64(1e9), Buffer.from('{}')]);
        expect(() => St.describeSafetensors(u8(big))).toThrow(B.MlParseError);
        const junk = Buffer.concat([F.u64(5), Buffer.from('{oops')]);
        expect(() => St.describeSafetensors(u8(junk))).toThrow(B.MlParseError);
    });

    it('caps the listed tensors', () => {
        const many: Record<string, unknown> = {};
        for (let i = 0; i < 2500; i++) many['t' + i] = { dtype: 'U8', shape: [1], data_offsets: [i, i + 1] };
        const m = St.describeSafetensors(u8(F.safetensors(many, 2500)));
        expect(section(m, 'Tensors')!.rows).toHaveLength(B.LIMITS.rows);
        expect(summaryOf(m, 'Tensors')).toBe('2,500');
    });
});

describe('GGUF', () => {
    const str = (s: string) => F.ggufString(s);
    const kvs = [
        ['general.architecture', 8, str('llama')],
        ['general.name', 8, str('tiny')],
        ['llama.block_count', 4, F.u32(2)],
        ['tokenizer.ggml.tokens', 9, Buffer.concat([F.u32(8), F.u64(3), str('a'), str('b'), str('c')])],
    ];
    const tensors = [{ name: 'tok_embd.weight', dims: [32, 4], type: 2, offset: 0 }, { name: 'norm.weight', dims: [4], type: 0, offset: 128 }];

    it('reads metadata, arrays and quantised tensors', () => {
        const m = Gg.describeGguf(u8(F.gguf(kvs as never, tensors)));
        expect(summaryOf(m, 'Architecture')).toBe('llama');
        expect(summaryOf(m, 'Layers')).toBe('2');
        expect(summaryOf(m, 'Parameters')).toContain('132');
        const rows = section(m, 'Tensors')!.rows;
        expect(rows[0]).toEqual(['tok_embd.weight', 'Q4_0', '[32, 4]', '128', '0', '72 B']);
        expect(section(m, 'Metadata')!.rows.find((r: string[]) => r[0] === 'tokenizer.ggml.tokens')![1]).toContain('array of 3 string: a, b, c');
    });

    it('reads the older 32-bit layout (version 1)', () => {
        const m = Gg.describeGguf(u8(F.gguf([['general.architecture', 8, F.ggufString('x', false)]] as never, [], 1)));
        expect(summaryOf(m, 'Architecture')).toBe('x');
    });

    it('keeps the metadata when the tensor table is cut off', () => {
        const full = F.gguf(kvs as never, tensors);
        const m = Gg.describeGguf(u8(full.subarray(0, full.length - 10)));
        expect(summaryOf(m, 'Architecture')).toBe('llama');
        expect(m.warnings.some((w: { text: string }) => /tensor list/.test(w.text))).toBe(true);
    });

    it('stops on absurd counts without allocating', () => {
        const huge = Buffer.concat([Buffer.from('GGUF'), F.u32(3), F.u64(1e12), F.u64(1e12)]);
        const m = Gg.describeGguf(u8(huge));
        expect(m.warnings.length).toBeGreaterThan(0);
        expect(() => Gg.describeGguf(u8(Buffer.from('GGUF\x09\x00\x00\x00rest'.padEnd(20, '\0'), 'latin1')))).toThrow(B.MlParseError);
    });
});

describe('ONNX', () => {
    it('reads opsets, inputs without initializers, outputs, operator counts and weights', () => {
        const m = Ox.describeOnnx(u8(F.onnxModel()));
        expect(summaryOf(m, 'Opset')).toBe('ai.onnx 17');
        expect(summaryOf(m, 'Producer')).toBe('tester 1.2');
        expect(summaryOf(m, 'Parameters')).toContain('12');
        expect(section(m, 'Inputs')!.rows).toEqual([['x', 'FLOAT', '[batch, 4]']]);
        expect(section(m, 'Outputs')!.rows).toEqual([['y', 'FLOAT', '[batch, 3]']]);
        expect(section(m, 'Operators')!.rows).toEqual([['Relu', '2'], ['Conv', '1']]);
        expect(section(m, 'Initializers')!.rows[0]).toEqual(['W', 'FLOAT', '[3, 4]', '12', '48 B']);
        expect(section(m, 'Metadata')!.rows).toEqual([['author', 'someone']]);
    });

    it('rejects truncated and random data', () => {
        const full = F.onnxModel();
        expect(() => Ox.describeOnnx(u8(full.subarray(0, 40)))).toThrow(B.MlParseError);
        expect(() => Ox.describeOnnx(u8(Buffer.from('this is plain text, not a protobuf')))).toThrow(B.MlParseError);
        expect(() => Ox.describeOnnx(u8(Buffer.from([0x0a, 0x05, 1, 2])))).toThrow(B.MlParseError);
    });
});

describe('Core ML', () => {
    it('reads the type, layers, inputs, outputs and metadata', () => {
        const m = Cm.describeCoreml(u8(F.coremlModel()));
        expect(summaryOf(m, 'Specification version')).toBe('5');
        expect(summaryOf(m, 'Model type')).toBe('Neural network classifier');
        expect(summaryOf(m, 'Layers')).toBe('2');
        expect(summaryOf(m, 'Author')).toBe('Someone');
        expect(section(m, 'Inputs')!.rows[0]).toEqual(['image', 'image 224 x 224 RGB', 'input picture']);
        expect(section(m, 'Outputs')!.rows[0][1]).toBe('array float32 [1000]');
        expect(section(m, 'Metadata')!.rows).toEqual([['k', 'v']]);
    });

    it('rejects data without a description', () => {
        expect(() => Cm.describeCoreml(u8(Buffer.from([0x08, 0x01])))).toThrow(B.MlParseError);
    });
});

describe('TFLite', () => {
    it('reads operator codes, subgraph inputs and outputs, operator counts and buffer sizes', () => {
        const m = Tf.describeTflite(u8(F.tfliteModel()));
        expect(summaryOf(m, 'Schema version')).toBe('3');
        expect(summaryOf(m, 'Description')).toBe('converted');
        expect(summaryOf(m, 'Operators')).toBe('3');
        expect(summaryOf(m, 'Weight and constant data')).toBe('10 B');
        expect(section(m, 'Operators used')!.rows).toEqual([['CONV_2D', '2'], ['FULLY_CONNECTED', '1']]);
        expect(section(m, 'Inputs and outputs')!.rows).toEqual([['main', 'input', 'input', 'FLOAT32', '[1, 4]'], ['main', 'output', 'output', 'FLOAT32', '[1, 3]']]);
        expect(section(m, 'Operator codes')!.rows).toEqual([['FULLY_CONNECTED'], ['CONV_2D (v2)']]);
    });

    it('falls back to the header and size when offsets are wrong', () => {
        const bad = Buffer.from(F.tfliteModel());
        bad.writeUInt32LE(0x7ffffff0, 0);
        const m = Tf.describeTflite(u8(bad));
        expect(m.sections).toHaveLength(0);
        expect(levels(m)).toContain('warn');
        expect(summaryOf(m, 'File size')).toBe(bad.length + ' B');
    });

    it('rejects a file without the TFL3 identifier', () => {
        expect(() => Tf.describeTflite(u8(Buffer.alloc(32)))).toThrow(B.MlParseError);
    });
});

describe('pickle walker', () => {
    it('flags os.system with its argument as a critical finding and never runs it', () => {
        const evil = u8(Buffer.from("cos\nsystem\n(S'echo pwned'\ntR.", 'latin1'));
        const scan = K.scan(evil, 0);
        expect(scan.stopped).toBe(true);
        expect(scan.findings).toEqual([{ call: 'os.system', argument: 'echo pwned' }]);
        const m = D.analyze('pkl', evil, null);
        return m.then((model: { warnings: { level: string; text: string }[] }) => {
            expect(model.warnings[0].level).toBe('critical');
            expect(model.warnings[0].text).toMatch(/os\.system/);
        });
    });

    it('flags builtins eval, resolved through STACK_GLOBAL, but treats plain builtins as unflagged', () => {
        const stream = F.op(0x80, 4, F.sbu('builtins'), F.sbu('eval'), 0x93, F.sbu('1+1'), 0x85, 'R', '.');
        const scan = K.scan(u8(stream), 0);
        expect(scan.findings[0].call).toBe('builtins.eval');
        expect(K.classify('builtins', 'set')).toBe('');
        expect(K.classify('builtins', 'getattr')).toBe('critical');
        expect(K.classify('socket', 'socket')).toBe('warn');
        expect(K.classify('collections', 'OrderedDict')).toBe('');
        expect(K.classify('numpy.core.multiarray', '_reconstruct')).toBe('');
    });

    it('lists the classes of real Python pickles without flags', async () => {
        for (const name of ['proto0.pkl', 'proto2.pkl', 'proto4.pkl']) {
            const m = await D.analyze('pkl', fixture(name), null);
            expect(levels(m)).not.toContain('critical');
            expect(summaryOf(m, 'Stream end')).toBe('reached normally');
        }
        const od = await D.analyze('pkl', fixture('proto2.pkl'), null);
        expect(section(od, 'Referenced classes and functions')!.rows[0].slice(0, 2)).toEqual(['collections', 'OrderedDict']);
    });

    it('reports a malformed stream instead of throwing', () => {
        expect(K.scan(u8(Buffer.from('0.')), 0).error).toMatch(/empty stack/);
        expect(K.scan(u8(Buffer.from([0x80, 4, 0xff])), 0).error).toMatch(/unknown opcode/);
        expect(K.scan(u8(Buffer.from([0x80, 4, 0x58, 0xff, 0xff, 0xff, 0x7f])), 0).stopped).toBe(false);
        expect(K.scan(u8(Buffer.from([0x80, 9])), 0).error).toMatch(/protocol/);
    });

    it('stops at the opcode limit', () => {
        const many = Buffer.alloc(B.LIMITS.pickleOps + 10);
        for (let i = 0; i < many.length; i += 2) { many[i] = 0x4e; many[i + 1] = 0x30; }
        const scan = K.scan(u8(many), 0);
        expect(scan.error).toMatch(/more than/);
        expect(scan.stopped).toBe(false);
        expect(scan.ops).toBeLessThanOrEqual(B.LIMITS.pickleOps + 1);
    });

    it('refuses text that is not a pickle', async () => {
        await expect(D.analyze('pkl', u8(Buffer.from('just some text')), null)).rejects.toThrow(B.MlParseError);
    });

    it('does not decompress, and says the file is compressed', async () => {
        const m = await D.analyze('joblib', u8(gzipSync(Buffer.from('data'))), null);
        expect(m.warnings[0].text).toMatch(/gzip compressed/);
    });
});

describe('PyTorch', () => {
    const tensors = [{ name: 'fc.weight', shape: [4, 3] }, { name: 'fc.bias', shape: [4], storage: 'HalfStorage' }];

    it('lists tensor names, shapes and types from a torch-style pickle', async () => {
        const m = await D.analyze('pkl', u8(F.torchPickle(tensors)), null);
        expect(summaryOf(m, 'Tensors')).toBe('2');
        expect(section(m, 'Tensors')!.rows).toEqual([['fc.weight', '', 'float32', '[4, 3]', '12', 'cpu'], ['fc.bias', '', 'float16', '[4]', '4', 'cpu']]);
        expect(levels(m)).not.toContain('critical');
    });

    it('reads a zip checkpoint (stored and deflated data.pkl) and counts storage files', async () => {
        for (const deflate of [false, true]) {
            const archive = u8(F.zip([{ name: 'model/data.pkl', data: F.torchPickle(tensors), deflate }, { name: 'model/version', data: '3\n' }, { name: 'model/data/0', data: Buffer.alloc(48) }, { name: 'model/data/1', data: Buffer.alloc(8) }]));
            const m = await D.analyze('pth', archive, inflate);
            expect(summaryOf(m, 'Tensors')).toBe('2');
            expect(summaryOf(m, 'Archive version')).toBe('3');
            expect(summaryOf(m, 'Tensor storage files')).toBe('2');
            expect(summaryOf(m, 'Tensor storage size')).toBe('56 B');
        }
    });

    it('raises the security warning for a checkpoint that smuggles os.system', async () => {
        const archive = u8(F.zip([{ name: 'm/data.pkl', data: Buffer.from("cos\nsystem\n(S'id'\ntR.", 'latin1') }]));
        const m = await D.analyze('pt', archive, null);
        expect(m.warnings[0].level).toBe('critical');
        expect(section(m, 'Dangerous calls')!.rows).toEqual([['os.system', 'id']]);
    });

    it('rejects a zip with no pickle inside', async () => {
        await expect(D.analyze('pt', u8(F.zip([{ name: 'a.txt', data: 'x' }])), null)).rejects.toThrow(B.MlParseError);
    });
});

describe('dispatch and hostile input', () => {
    it('routes by extension and content', async () => {
        expect((await D.analyze('npz', fixture('f32.npy'), null)).format).toBe('NumPy array');
        expect((await D.analyze('pt', fixture('f32.npy'), null)).format).toBe('NumPy array');
        await expect(D.analyze('npz', u8(Buffer.from('not a zip at all')), null)).rejects.toThrow(B.MlParseError);
        await expect(D.analyze('exe', u8(Buffer.from('x')), null)).rejects.toThrow(B.MlParseError);
        await expect(D.analyze('pkl', new Uint8Array(0), null)).rejects.toThrow(B.MlParseError);
    });

    it('never throws anything but MlParseError on truncated or damaged input', async () => {
        const samples: [string, Uint8Array][] = [
            ['npy', fixture('f32.npy')], ['npz', fixture('compressed.npz')], ['safetensors', u8(F.safetensors({ a: { dtype: 'F32', shape: [2], data_offsets: [0, 8] } }, 8))],
            ['gguf', u8(F.gguf([['general.architecture', 8, F.ggufString('llama')]] as never, [{ name: 't', dims: [32], type: 2, offset: 0 }]))],
            ['onnx', u8(F.onnxModel())], ['mlmodel', u8(F.coremlModel())], ['tflite', u8(F.tfliteModel())], ['pkl', u8(F.torchPickle([{ name: 'w', shape: [2] }]))],
            ['pth', u8(F.zip([{ name: 'm/data.pkl', data: F.torchPickle([{ name: 'w', shape: [2] }]) }]))],
        ];
        for (const [ext, bytes] of samples) {
            for (let cut = 0; cut < bytes.length; cut += Math.max(1, Math.floor(bytes.length / 40))) {
                try {
                    await D.analyze(ext, bytes.subarray(0, cut), inflate);
                } catch (err) {
                    expect(err, ext + ' cut at ' + cut).toBeInstanceOf(B.MlParseError);
                }
            }
            const damaged = Uint8Array.from(bytes);
            for (let i = 0; i < damaged.length; i += 7) damaged[i] ^= 0xa5;
            try {
                await D.analyze(ext, damaged, inflate);
            } catch (err) {
                expect(err, ext + ' damaged').toBeInstanceOf(B.MlParseError);
            }
        }
    });
});
