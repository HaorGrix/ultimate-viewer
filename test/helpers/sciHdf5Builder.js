/* Builds small, valid HDF5 files by hand for the scientific array tests (no HDF5 library is installed). Two kinds:
 * buildOldStyle (superblock 0, object header version 1, symbol-table groups, v1 B-tree, local heap) and
 * buildNewStyle (superblock 2, object header version 2, link messages). Addresses are relative to the signature. */
'use strict';

const UNDEF = Buffer.alloc(8, 0xff);

class Out {
    constructor() { this.parts = []; this.len = 0; }
    get pos() { return this.len; }
    add(buf) { const at = this.len; this.parts.push(Buffer.from(buf)); this.len += buf.length; return at; }
    align(n) { const pad = (n - (this.len % n)) % n; if (pad) this.add(Buffer.alloc(pad)); }
    bytes() { return Buffer.concat(this.parts); }
}
const u16 = (v) => { const b = Buffer.alloc(2); b.writeUInt16LE(v); return b; };
const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
const pad8 = (b) => Buffer.concat([b, Buffer.alloc((8 - (b.length % 8)) % 8)]);

const dsV1 = (dims) => Buffer.concat([Buffer.from([1, dims.length, 0, 0, 0, 0, 0, 0]), ...dims.map(u64)]);
const dtInt32 = () => Buffer.concat([Buffer.from([0x10, 0x08, 0, 0]), u32(4), u16(0), u16(32)]);
const dtFloat64 = () => Buffer.concat([Buffer.from([0x11, 0x20, 0x3f, 0]), u32(8), u16(0), u16(64), Buffer.from([52, 11, 0, 52]), u32(1023)]);
const dtString = (n) => Buffer.concat([Buffer.from([0x13, 0, 0, 0]), u32(n)]);
const layoutContig = (addr, size) => Buffer.concat([Buffer.from([3, 1]), u64(addr), u64(size)]);

function msgV1(type, data, flags) {
    const d = pad8(data);
    return Buffer.concat([u16(type), u16(d.length), Buffer.from([flags || 0, 0, 0, 0]), d]);
}
function headerV1(messages) {
    const body = Buffer.concat(messages);
    return Buffer.concat([Buffer.from([1, 0]), u16(messages.length), u32(1), u32(body.length), Buffer.alloc(4), body]);
}
function attrV1(name, dt, ds, data) {
    const n = Buffer.concat([Buffer.from(name), Buffer.from([0])]);
    return Buffer.concat([Buffer.from([1, 0]), u16(n.length), u16(dt.length), u16(ds.length), pad8(n), pad8(dt), pad8(ds), data]);
}

/** Old-style file. Returns a Buffer; the tree is /, /ints (int32 [2,3] = -1,2,3,4,5,6), /title attr, /g/{f64, chunked, loop}. */
function buildOldStyle() {
    const o = new Out();
    o.add(Buffer.alloc(96)); // superblock, written last
    const heapNames = [];
    const group = (children) => {
        // children: [{ name, addr }]
        const heapData = Buffer.alloc(8);
        const offsets = [];
        let blob = heapData;
        for (const c of children) { offsets.push(blob.length); blob = Buffer.concat([blob, pad8(Buffer.from(c.name + '\0'))]); }
        heapNames.push(blob);
        o.align(8);
        const dataAddr = o.pos + 32;
        const heapAddr = o.add(Buffer.concat([Buffer.from('HEAP'), Buffer.from([1, 0, 0, 0]), u64(blob.length), u64(1), u64(dataAddr)]));
        o.add(blob);
        o.align(8);
        const snodAddr = o.add(Buffer.concat([Buffer.from('SNOD'), Buffer.from([1, 0]), u16(children.length), ...children.map((c, i) => Buffer.concat([u64(offsets[i]), u64(c.addr), u32(0), u32(0), Buffer.alloc(16)]))]));
        o.align(8);
        const btreeAddr = o.add(Buffer.concat([Buffer.from('TREE'), Buffer.from([0, 0]), u16(1), UNDEF, UNDEF, u64(0), u64(snodAddr), u64(offsets[offsets.length - 1])]));
        o.align(8);
        return { btreeAddr, heapAddr };
    };
    const header = (messages) => { o.align(8); return o.add(headerV1(messages)); };

    // g/f64 data and header
    o.align(8);
    const f64Data = o.add(Buffer.concat([1.5, -2.25, 1e10].map((v) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return b; })));
    const f64 = header([msgV1(1, dsV1([3])), msgV1(3, dtFloat64()), msgV1(8, layoutContig(f64Data, 24))]);
    const chunked = header([
        msgV1(1, dsV1([2, 3])), msgV1(3, dtInt32()),
        msgV1(8, Buffer.concat([Buffer.from([3, 2, 3]), UNDEF, u32(1), u32(3), u32(4)])),
        msgV1(0x0b, Buffer.concat([Buffer.from([1, 1, 0, 0, 0, 0, 0, 0]), u16(1), u16(0), u16(0), u16(1), u32(6), Buffer.alloc(4)])),
    ]);
    // root address is known only after g; reserve root header later by two-pass: write g first with a placeholder loop address
    const rootPlaceholder = o.pos; // overwritten below via second build of g
    void rootPlaceholder;
    // ints
    o.align(8);
    const intData = o.add(Buffer.concat([-1, 2, 3, 4, 5, 6].map((v) => { const b = Buffer.alloc(4); b.writeInt32LE(v); return b; })));
    const unitsAttr = attrV1('units', dtString(3), dsV1([]), Buffer.from('m/s'));
    const ints = header([msgV1(1, dsV1([2, 3])), msgV1(3, dtInt32()), msgV1(8, layoutContig(intData, 24)), msgV1(0x0c, unitsAttr)]);

    // Root header address must exist before g's loop entry. Reserve it: root header has fixed size (symtab msg + attr).
    const titleAttr = attrV1('title', dtString(5), dsV1([]), Buffer.from('hello'));
    const rootMsgsSize = msgV1(0x11, Buffer.alloc(16)).length + msgV1(0x0c, titleAttr).length + 16;
    o.align(8);
    const rootAddr = o.pos;
    o.add(Buffer.alloc(rootMsgsSize));
    const g = group([{ name: 'chunked', addr: chunked }, { name: 'f64', addr: f64 }, { name: 'loop', addr: rootAddr }]);
    const gHeader = header([msgV1(0x11, Buffer.concat([u64(g.btreeAddr), u64(g.heapAddr)]))]);
    const r = group([{ name: 'g', addr: gHeader }, { name: 'ints', addr: ints }]);
    const rootHeader = headerV1([msgV1(0x11, Buffer.concat([u64(r.btreeAddr), u64(r.heapAddr)])), msgV1(0x0c, titleAttr)]);
    const all = o.bytes();
    rootHeader.copy(all, rootAddr);
    const sb = Buffer.concat([
        Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 8, 8, 0]), u16(4), u16(16), u32(0),
        u64(0), UNDEF, u64(all.length), UNDEF,
        u64(0), u64(rootAddr), u32(1), u32(0), u64(r.btreeAddr), u64(r.heapAddr),
    ]);
    sb.copy(all, 0);
    return all;
}

/** New-style file: / has link messages to /grid (float32 [2], 0.5 and 4) and /sub (group with /sub/n int32 scalar 7). */
function buildNewStyle() {
    const o = new Out();
    o.add(Buffer.alloc(48));
    const ohdr = (messages) => {
        const body = Buffer.concat(messages.map(([type, data]) => Buffer.concat([Buffer.from([type]), u16(data.length), Buffer.from([0]), data])));
        o.align(8);
        return o.add(Buffer.concat([Buffer.from('OHDR'), Buffer.from([2, 0, body.length]), body, Buffer.alloc(4)]));
    };
    const dsV2 = (dims) => Buffer.concat([Buffer.from([2, dims.length, 0, dims.length ? 1 : 0]), ...dims.map(u64)]);
    const dtF32 = Buffer.concat([Buffer.from([0x11, 0x20, 0x1f, 0]), u32(4), u16(0), u16(32), Buffer.from([23, 8, 0, 23]), u32(127)]);
    const link = (name, addr) => Buffer.concat([Buffer.from([1, 0, name.length]), Buffer.from(name), u64(addr)]);
    o.align(8);
    const gridData = o.add(Buffer.concat([0.5, 4].map((v) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b; })));
    const grid = ohdr([[1, dsV2([2])], [3, dtF32], [8, layoutContig(gridData, 8)]]);
    o.align(8);
    const nData = o.add(u32(7));
    const n = ohdr([[1, dsV2([])], [3, dtInt32()], [8, layoutContig(nData, 4)]]);
    const sub = ohdr([[6, link('n', n)]]);
    const rootAddr = ohdr([[6, link('grid', grid)], [6, link('sub', sub)], [6, Buffer.concat([Buffer.from([1, 8, 1, 4]), Buffer.from('soft'), u16(5), Buffer.from('/grid')])]]);
    const all = o.bytes();
    Buffer.concat([Buffer.from([0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a, 2, 8, 8, 0]), u64(0), UNDEF, u64(all.length), u64(rootAddr), Buffer.alloc(4)]).copy(all, 0);
    return all;
}

module.exports = { buildOldStyle, buildNewStyle };
