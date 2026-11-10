'use strict';
/* Hand-built tiny files for the machine-learning reader tests. Nothing here reads from disk. */
const zlib = require('node:zlib');

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

/** A zip archive. entries: [{ name, data, deflate? }]. */
function zip(entries) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const e of entries) {
        const raw = Buffer.from(e.data);
        const body = e.deflate ? zlib.deflateRawSync(raw) : raw;
        const name = Buffer.from(e.name);
        const local = Buffer.concat([u32(0x04034b50), u16(20), u16(0), u16(e.deflate ? 8 : 0), u16(0), u16(0), u32(0), u32(body.length), u32(raw.length), u16(name.length), u16(0), name, body]);
        centrals.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0), u16(e.deflate ? 8 : 0), u16(0), u16(0), u32(0), u32(body.length), u32(raw.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name]));
        locals.push(local);
        offset += local.length;
    }
    const dir = Buffer.concat(centrals);
    const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(dir.length), u32(offset), u16(0)]);
    return Buffer.concat([...locals, dir, end]);
}

function safetensors(header, dataLength) {
    const json = Buffer.from(JSON.stringify(header));
    return Buffer.concat([u64(json.length), json, Buffer.alloc(dataLength)]);
}

const ggufString = (s, wide = true) => { const b = Buffer.from(s); return Buffer.concat([wide ? u64(b.length) : u32(b.length), b]); };

/** kvs: [[key, type, valueBuffer]]; tensors: [{ name, dims, type, offset }] */
function gguf(kvs, tensors, version = 3) {
    const wide = version >= 2;
    const len = (n) => (wide ? u64(n) : u32(n));
    const parts = [Buffer.from('GGUF'), u32(version), len(tensors.length), len(kvs.length)];
    for (const [key, type, value] of kvs) parts.push(ggufString(key, wide), u32(type), value);
    for (const t of tensors) {
        parts.push(ggufString(t.name, wide), u32(t.dims.length));
        for (const d of t.dims) parts.push(len(d));
        parts.push(u32(t.type), u64(t.offset));
    }
    return Buffer.concat(parts);
}

// ---- protobuf ----
const varint = (n) => {
    const out = [];
    let v = BigInt(n);
    if (v < 0n) v = BigInt.asUintN(64, v);
    do {
        let b = Number(v & 0x7fn);
        v >>= 7n;
        if (v) b |= 0x80;
        out.push(b);
    } while (v);
    return Buffer.from(out);
};
const pbVarint = (num, value) => Buffer.concat([varint(num * 8), varint(value)]);
const pbBytes = (num, data) => { const b = Buffer.isBuffer(data) ? data : Buffer.from(data); return Buffer.concat([varint(num * 8 + 2), varint(b.length), b]); };

function onnxModel() {
    const dim = (v) => pbBytes(1, typeof v === 'number' ? pbVarint(1, v) : pbBytes(2, v));
    const valueInfo = (name, elemType, dims) => Buffer.concat([pbBytes(1, name), pbBytes(2, pbBytes(1, Buffer.concat([pbVarint(1, elemType), pbBytes(2, Buffer.concat(dims.map(dim)))])))]);
    const node = (op, input, output, name) => Buffer.concat([pbBytes(1, input), pbBytes(2, output), pbBytes(3, name), pbBytes(4, op)]);
    const initializer = Buffer.concat([pbVarint(1, 3), pbVarint(1, 4), pbVarint(2, 1), pbBytes(8, 'W'), pbBytes(9, Buffer.alloc(48))]);
    const graph = Buffer.concat([
        pbBytes(1, node('Conv', 'x', 'h', 'c1')), pbBytes(1, node('Relu', 'h', 'r', 'a1')), pbBytes(1, node('Relu', 'r', 'y', 'a2')),
        pbBytes(2, 'tiny'), pbBytes(5, initializer),
        pbBytes(11, valueInfo('x', 1, ['batch', 4])), pbBytes(11, valueInfo('W', 1, [3, 4])), pbBytes(12, valueInfo('y', 1, ['batch', 3])),
    ]);
    return Buffer.concat([pbVarint(1, 8), pbBytes(2, 'tester'), pbBytes(3, '1.2'), pbBytes(7, graph), pbBytes(8, Buffer.concat([pbBytes(1, ''), pbVarint(2, 17)])), pbBytes(14, Buffer.concat([pbBytes(1, 'author'), pbBytes(2, 'someone')]))]);
}

function coremlModel() {
    const feature = (name, typeBody, desc) => Buffer.concat([pbBytes(1, name), desc ? pbBytes(2, desc) : Buffer.alloc(0), pbBytes(3, typeBody)]);
    const imageType = pbBytes(4, Buffer.concat([pbVarint(1, 224), pbVarint(2, 224), pbVarint(3, 20)]));
    const arrayType = pbBytes(5, Buffer.concat([pbVarint(1, 1000), pbVarint(2, 65568)]));
    const description = Buffer.concat([pbBytes(1, feature('image', imageType, 'input picture')), pbBytes(10, feature('scores', arrayType)), pbBytes(100, Buffer.concat([pbBytes(1, 'A classifier'), pbBytes(3, 'Someone'), pbBytes(100, Buffer.concat([pbBytes(1, 'k'), pbBytes(2, 'v')]))]))]);
    const layers = Buffer.concat([pbBytes(1, 'layer-a'), pbBytes(1, 'layer-b')]);
    return Buffer.concat([pbVarint(1, 5), pbBytes(2, description), pbBytes(403, layers)]);
}

// ---- FlatBuffers (laid out parent first; offsets run forward) ----
function flat(root) {
    const align4 = (n) => (n + 3) & ~3;
    const sizeOf = (n) => {
        if (n.kind === 'string') return align4(4 + Buffer.byteLength(n.value) + 1);
        if (n.kind === 'ints') return align4(4 + n.values.length * 4);
        if (n.kind === 'bytes') return align4(4 + n.value.length);
        if (n.kind === 'offsets') return align4(4 + n.items.length * 4);
        if (n.kind === 'table') return 4 + n.fields.length * 4;
        return 0;
    };
    // collect nodes in discovery order; a table's vtable is a separate node placed right after the table
    const order = [];
    const visit = (n) => {
        order.push(n);
        if (n.kind === 'table') order.push({ kind: 'vtable', of: n });
        if (n.kind === 'table') n.fields.forEach((f) => { if (f.ref) visit(f.ref); });
        if (n.kind === 'offsets') n.items.forEach(visit);
    };
    visit(root);
    let addr = 8;
    order.forEach((n) => {
        n.addr = addr;
        addr += n.kind === 'vtable' ? 4 + n.of.maxIndex() * 2 + 2 : sizeOf(n);
        addr = align4(addr);
    });
    const out = Buffer.alloc(addr);
    out.writeUInt32LE(root.addr, 0);
    out.write('TFL3', 4, 'latin1');
    order.forEach((n) => {
        if (n.kind === 'string') { out.writeUInt32LE(Buffer.byteLength(n.value), n.addr); out.write(n.value, n.addr + 4); }
        else if (n.kind === 'ints') { out.writeUInt32LE(n.values.length, n.addr); n.values.forEach((v, i) => out.writeInt32LE(v, n.addr + 4 + i * 4)); }
        else if (n.kind === 'bytes') { out.writeUInt32LE(n.value.length, n.addr); Buffer.from(n.value).copy(out, n.addr + 4); }
        else if (n.kind === 'offsets') { out.writeUInt32LE(n.items.length, n.addr); n.items.forEach((c, i) => out.writeUInt32LE(c.addr - (n.addr + 4 + i * 4), n.addr + 4 + i * 4)); }
        else if (n.kind === 'vtable') {
            const t = n.of;
            const count = t.maxIndex();
            out.writeUInt16LE(4 + count * 2, n.addr);
            out.writeUInt16LE(4 + t.fields.length * 4, n.addr + 2);
            for (let i = 0; i < count; i++) {
                const slot = t.fields.findIndex((f) => f.index === i);
                out.writeUInt16LE(slot < 0 ? 0 : 4 + slot * 4, n.addr + 4 + i * 2);
            }
        } else if (n.kind === 'table') {
            const vt = order.find((x) => x.kind === 'vtable' && x.of === n);
            out.writeInt32LE(n.addr - vt.addr, n.addr);
            n.fields.forEach((f, slot) => {
                const at = n.addr + 4 + slot * 4;
                if (f.ref) out.writeUInt32LE(f.ref.addr - at, at);
                else out.writeInt32LE(f.value, at);
            });
        }
    });
    return out;
}
const fbTable = (fields) => ({ kind: 'table', fields, maxIndex() { return Math.max(...this.fields.map((f) => f.index)) + 1; } });
const fbString = (value) => ({ kind: 'string', value });
const fbInts = (values) => ({ kind: 'ints', values });
const fbBytes = (value) => ({ kind: 'bytes', value });
const fbOffsets = (items) => ({ kind: 'offsets', items });

function tfliteModel() {
    const opcode = (code, version) => fbTable([{ index: 3, value: code }, { index: 2, value: version }]);
    const tensor = (name, shape, type, buffer) => fbTable([{ index: 0, ref: fbInts(shape) }, { index: 1, value: type }, { index: 2, value: buffer }, { index: 3, ref: fbString(name) }]);
    const operator = (code) => fbTable([{ index: 0, value: code }]);
    const subgraph = fbTable([
        { index: 0, ref: fbOffsets([tensor('input', [1, 4], 0, 1), tensor('output', [1, 3], 0, 2)]) },
        { index: 1, ref: fbInts([0]) }, { index: 2, ref: fbInts([1]) },
        { index: 3, ref: fbOffsets([operator(0), operator(1), operator(1)]) }, { index: 4, ref: fbString('main') },
    ]);
    const buffer = (data) => fbTable(data ? [{ index: 0, ref: fbBytes(data) }] : [{ index: 1, value: 0 }]);
    const model = fbTable([
        { index: 0, value: 3 },
        { index: 1, ref: fbOffsets([opcode(9, 1), opcode(3, 2)]) },
        { index: 2, ref: fbOffsets([subgraph]) },
        { index: 3, ref: fbString('converted') },
        { index: 4, ref: fbOffsets([buffer(null), buffer([1, 2, 3, 4, 5, 6, 7, 8]), buffer([9, 9])]) },
    ]);
    return flat(model);
}

// ---- pickle opcodes ----
const op = (...parts) => Buffer.concat(parts.map((p) => (typeof p === 'number' ? Buffer.from([p]) : Buffer.isBuffer(p) ? p : Buffer.from(p, 'latin1'))));
const sbu = (s) => op(0x8c, s.length, s);
const binint = (n) => op(0x4a, u32(n >>> 0));
const globalOp = (module, name) => op('c', module + '\n' + name + '\n');

/** A torch.save-style state dict (protocol 2): OrderedDict of name -> _rebuild_tensor_v2(persid storage, 0, shape, stride, False, OrderedDict()). */
function torchPickle(tensors) {
    const parts = [op(0x80, 2), globalOp('collections', 'OrderedDict'), op(0x29, 'R', 'q', 0, '(')];
    tensors.forEach((t, i) => {
        parts.push(op('X', u32(t.name.length), t.name));
        parts.push(globalOp('torch._utils', '_rebuild_tensor_v2'));
        parts.push(op('('));
        parts.push(op('(', 'X', u32(7), 'storage'), globalOp('torch', t.storage || 'FloatStorage'), op('X', u32(String(i).length), String(i)), op('X', u32(3), 'cpu'), binint(t.shape.reduce((a, b) => a * b, 1)), op('t', 'Q'));
        parts.push(binint(0));
        parts.push(op('('), ...t.shape.map(binint), op('t'));
        parts.push(op('('), ...t.shape.map(() => binint(1)), op('t'));
        parts.push(op(0x89), globalOp('collections', 'OrderedDict'), op(0x29, 'R', 't', 'R'));
    });
    parts.push(op('u', '.'));
    return Buffer.concat(parts);
}

module.exports = { zip, safetensors, gguf, ggufString, u32, u64, varint, pbVarint, pbBytes, onnxModel, coremlModel, tfliteModel, op, sbu, binint, globalOp, torchPickle };
