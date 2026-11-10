/* Builders for tiny statistics and database files used by test/statdb.test.js. Nothing here reads real data. */
import zlib from 'node:zlib';

export class W {
    constructor(little = true) { this.bytes = []; this.little = little; }
    get length() { return this.bytes.length; }
    u8(v) { this.bytes.push(v & 255); return this; }
    raw(arr) { for (const b of arr) this.bytes.push(b); return this; }
    uint(v, size) {
        const out = [];
        let x = BigInt(v);
        for (let i = 0; i < size; i++) { out.push(Number(x & 255n)); x >>= 8n; }
        if (!this.little) out.reverse();
        return this.raw(out);
    }
    u16(v) { return this.uint(v & 0xffff, 2); }
    u32(v) { return this.uint(BigInt.asUintN(32, BigInt(v)), 4); }
    u64(v) { return this.uint(v, 8); }
    f32(v) { const b = Buffer.alloc(4); if (this.little) b.writeFloatLE(v); else b.writeFloatBE(v); return this.raw(b); }
    f64(v) { const b = Buffer.alloc(8); if (this.little) b.writeDoubleLE(v); else b.writeDoubleBE(v); return this.raw(b); }
    str(s, n, fill = 0) { const b = Buffer.from(s, 'latin1'); for (let i = 0; i < n; i++) this.bytes.push(i < b.length ? b[i] : fill); return this; }
    pad(n, fill = 0) { for (let i = 0; i < n; i++) this.bytes.push(fill); return this; }
    done() { return new Uint8Array(this.bytes); }
}

/** Stata format 114: three variables (price double, n int with value labels, name str5) and two rows. */
export function dta114Bytes() {
    const w = new W(true);
    w.u8(114).u8(2).u8(1).u8(0).u16(3).u32(2).str('Test data', 81).str('10 Nov 2026 12:00', 18);
    w.u8(255).u8(252).u8(5);
    w.str('price', 33).str('n', 33).str('name', 33);
    w.pad(8);
    w.str('%9.0g', 49).str('%8.0g', 49).str('%9s', 49);
    w.str('', 33).str('agegrp', 33).str('', 33);
    w.str('Unit price', 81).str('Count', 81).str('Name', 81);
    w.u8(0).u32(0);
    w.f64(9.5).u16(1).str('ab', 5);
    w.f64(Math.pow(2, 1023) * 1.9999).u16(32741).str('abcde', 5);
    const table = new W(true).u32(2).u32(10).u32(0).u32(6).u32(1).u32(2).raw(Buffer.from('Young\0Old\0'));
    w.u32(table.length - 8).str('agegrp', 33).pad(3).raw(table.bytes);
    return w.done();
}

/** Stata format 118 (tagged layout, little-endian) with the same three variables and two rows. */
export function dta118Bytes() {
    const parts = {};
    const tag = (name, body) => Buffer.concat([Buffer.from('<' + name + '>'), Buffer.from(body), Buffer.from('</' + name + '>')]);
    const nvar = 3;
    parts.header = (() => {
        const h = new W(true);
        h.raw(Buffer.from('<release>118</release>')).raw(Buffer.from('<byteorder>LSF</byteorder>')).raw(Buffer.from('<K>')).u16(nvar).raw(Buffer.from('</K>'));
        h.raw(Buffer.from('<N>')).u64(2).raw(Buffer.from('</N>')).raw(Buffer.from('<label>')).u16(9).raw(Buffer.from('Test data')).raw(Buffer.from('</label>'));
        h.raw(Buffer.from('<timestamp>')).u8(17).raw(Buffer.from('10 Nov 2026 12:00')).raw(Buffer.from('</timestamp>'));
        return Buffer.concat([Buffer.from('<header>'), Buffer.from(h.bytes), Buffer.from('</header>')]);
    })();
    const types = new W(true).u16(65526).u16(65529).u16(5).done();
    const names = new W(true).str('price', 129).str('n', 129).str('name', 129).done();
    const sortlist = new W(true).pad((nvar + 1) * 2).done();
    const formats = new W(true).str('%9.0g', 57).str('%8.0g', 57).str('%9s', 57).done();
    const lblNames = new W(true).str('', 129).str('agegrp', 129).str('', 129).done();
    const varLabels = new W(true).str('Unit price', 321).str('Count', 321).str('Name', 321).done();
    const data = new W(true).f64(9.5).u16(1).str('ab', 5).f64(Math.pow(2, 1023) * 1.9999).u16(32741).str('abcde', 5).done();
    const lbl = new W(true);
    lbl.str('agegrp', 129).pad(3).u32(2).u32(10).u32(0).u32(6).u32(1).u32(2).raw(Buffer.from('Young\0Old\0'));
    const lblRec = new W(true).u32(lbl.length - 129 - 3 - 8).raw(lbl.bytes).done();
    const valueLabels = Buffer.concat([Buffer.from('<lbl>'), Buffer.from(lblRec), Buffer.from('</lbl>')]);
    const sections = [
        ['stata_data', null], ['map', null],
        ['variable_types', types], ['varnames', names], ['sortlist', sortlist], ['formats', formats], ['value_label_names', lblNames], ['variable_labels', varLabels],
        ['characteristics', Buffer.alloc(0)], ['data', data], ['strls', Buffer.alloc(0)], ['value_labels', valueLabels],
    ];
    const open = Buffer.from('<stata_dta>');
    const mapLen = Buffer.from('<map>').length + 14 * 8 + Buffer.from('</map>').length;
    let pos = open.length + parts.header.length;
    const offsets = [0, pos];
    pos += mapLen;
    const bodies = [];
    for (const [name, body] of sections.slice(2)) { offsets.push(pos); const b = tag(name, body); bodies.push(b); pos += b.length; }
    offsets.push(pos, pos + Buffer.from('</stata_dta>').length);
    const map = new W(true);
    map.raw(Buffer.from('<map>'));
    for (let i = 0; i < 14; i++) map.u64(offsets[i] || 0);
    map.raw(Buffer.from('</map>'));
    return new Uint8Array(Buffer.concat([open, parts.header, Buffer.from(map.bytes), ...bodies, Buffer.from('</stata_dta>')]));
}

/** SPSS: numeric "age" and string "city"(width 8), with a value label on age; uncompressed or bytecode compressed. */
export function savBytes(compressed) {
    const w = new W(true);
    w.str('$FL2', 4).str('@(#) SPSS DATA FILE test', 60, 0x20).u32(2).u32(2).u32(compressed ? 1 : 0).u32(0).u32(2).f64(100).str('10 Nov 26', 9).str('12:00:00', 8).str('Survey', 64, 0x20).pad(3);
    const variable = (type, name, label, print) => {
        w.u32(2).u32(type).u32(label ? 1 : 0).u32(0).u32(print).u32(print).str(name, 8, 0x20);
        if (label) { w.u32(label.length).str(label, Math.ceil(label.length / 4) * 4); }
    };
    variable(0, 'AGE', 'Age in years', (5 << 16) | (8 << 8));
    variable(8, 'CITY', 'City', (1 << 16) | (8 << 8));
    w.u32(3).u32(1).f64(30).u8(5).str('Adult', 7).u32(4).u32(1).u32(1);
    const longNames = 'AGE=age_years\tCITY=city_name';
    w.u32(7).u32(13).u32(1).u32(longNames.length).raw(Buffer.from(longNames));
    w.u32(999).u32(0);
    const cases = [[25, 'Dhaka'], [30, 'Khulna']];
    if (!compressed) {
        for (const [age, city] of cases) { w.f64(age); w.str(city, 8, 0x20); }
    } else {
        // Row 1: age 25 as code 125, city raw. Row 2: age 30 as code 130, city raw; then end marker.
        w.raw([125, 253, 130, 253, 252, 0, 0, 0]).str('Dhaka', 8, 0x20).str('Khulna', 8, 0x20);
    }
    return w.done();
}

/** SAS transport v5 with one numeric (IBM float) and one character variable and two rows. */
export function xptBytes() {
    const rec = (s) => new W().str(s, 80, 0x20).done();
    const w = new W(false);
    w.raw(rec('HEADER RECORD*******LIBRARY HEADER RECORD!!!!!!!000000000000000000000000000000  '));
    w.raw(rec('SAS     SAS     SASLIB  6.06    bsd4.2                          10NOV26:12:00:00'));
    w.raw(rec('10NOV26:12:00:00'));
    w.raw(rec('HEADER RECORD*******MEMBER  HEADER RECORD!!!!!!!000000000000000001600000000140  '));
    w.raw(rec('HEADER RECORD*******DSCRPTR HEADER RECORD!!!!!!!000000000000000000000000000000  '));
    w.raw(rec('SAS     SURVEY  SASDATA 6.06    bsd4.2                          10NOV26:12:00:00'));
    const second = new W(false).str('10NOV26:12:00:00', 16, 0x20).str('', 16, 0x20).str('Survey data', 40, 0x20).str('', 8, 0x20).pad(0).done();
    w.raw(new W().raw(second).str('', 80 - second.length, 0x20).done());
    w.raw(rec('HEADER RECORD*******NAMESTR HEADER RECORD!!!!!!!000000000200000000000000000000  '));
    const namestr = (type, len, num, name, label, pos) => {
        const n = new W(false);
        n.uint(type, 2).uint(0, 2).uint(len, 2).uint(num, 2).str(name, 8, 0x20).str(label, 40, 0x20).str('', 8, 0x20).uint(0, 2).uint(0, 2).uint(0, 2).uint(0, 2).str('', 8, 0x20).uint(0, 2).uint(0, 2).uint(pos, 4);
        return new W(false).raw(n.bytes).pad(NAMESTR - n.length).done();
    };
    const NAMESTR = 140;
    w.raw(namestr(1, 8, 1, 'WEIGHT', 'Body weight', 0)).raw(namestr(2, 4, 2, 'NAME', 'Name', 8));
    w.pad(80 - ((NAMESTR * 2) % 80), 0x20);
    w.raw(rec('HEADER RECORD*******OBS     HEADER RECORD!!!!!!!000000000000000000000000000000  '));
    // 70.5 = 0x4246800000000000 in IBM format; missing value ".".
    w.raw([0x42, 0x46, 0x80, 0, 0, 0, 0, 0]).str('Abul', 4, 0x20);
    w.raw([0x2e, 0, 0, 0, 0, 0, 0, 0]).str('Rina', 4, 0x20);
    w.pad(80 - ((24) % 80), 0x20);
    return w.done();
}

/** SAS7BDAT: 32 bit, little-endian, uncompressed, columns "name" (string 6) and "score" (numeric 8), two rows. */
export function sasBytes() {
    const headerSize = 1024;
    const pageSize = 4096;
    const w = new W(true);
    w.raw([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xc2, 0xea, 0x81, 0x60, 0xb3, 0x14, 0x11, 0xcf, 0xbd, 0x92, 0x08, 0x00, 0x09, 0xc7, 0x31, 0x8c, 0x18, 0x1f, 0x10, 0x11]);
    w.pad(headerSize - 32);
    const b = w.bytes;
    b[37] = 1; b[70] = 20;
    Buffer.from('CLASS').forEach((c, i) => { b[92 + i] = c; });
    Buffer.from('DATA').forEach((c, i) => { b[156 + i] = c; });
    const put32 = (at, v) => { b[at] = v & 255; b[at + 1] = (v >> 8) & 255; b[at + 2] = (v >> 16) & 255; b[at + 3] = (v >> 24) & 255; };
    put32(196, headerSize); put32(200, pageSize); put32(204, 2);
    Buffer.from('9.4').forEach((c, i) => { b[216 + i] = c; });
    // Meta page.
    const page = Buffer.alloc(pageSize);
    page.writeUInt16LE(0, 16); page.writeUInt16LE(0, 18);
    const subs = [];
    const row = Buffer.alloc(80);
    row.writeUInt32LE(0xf7f7f7f7, 0); row.writeUInt32LE(14, 20); row.writeUInt32LE(2, 24); row.writeUInt32LE(2, 36); row.writeUInt32LE(0, 40); row.writeUInt32LE(2, 60);
    subs.push(row);
    const colSize = Buffer.alloc(12); colSize.writeUInt32LE(0xf6f6f6f6, 0); colSize.writeUInt32LE(2, 4); subs.push(colSize);
    const text = Buffer.alloc(64); text.writeUInt32LE(0xfffffffd, 0); text.writeUInt16LE(60, 4);
    // text block bytes start at subheader + 4: block offset 0 is the size field; strings at offset 12..
    Buffer.from('nameBest12 scoreDOUBLE').copy(text, 4 + 8);
    subs.push(text);
    // layout inside the block (block = text.subarray(4)): offset 8 "name"(4) ... we address by (offset,length) pairs below
    const nameSub = Buffer.alloc(36); nameSub.writeUInt32LE(0xffffffff, 0); nameSub.writeUInt16LE(nameSub.length, 4);
    const n0 = 4 + 8; nameSub.writeUInt16LE(0, n0); nameSub.writeUInt16LE(8, n0 + 2); nameSub.writeUInt16LE(4, n0 + 4);
    nameSub.writeUInt16LE(0, n0 + 8); nameSub.writeUInt16LE(19, n0 + 10); nameSub.writeUInt16LE(5, n0 + 12);
    subs.push(nameSub);
    const attr = Buffer.alloc(44); attr.writeUInt32LE(0xfffffffc, 0); attr.writeUInt16LE(attr.length, 4);
    attr.writeUInt32LE(0, 16); attr.writeUInt32LE(6, 20); attr[26] = 2;
    attr.writeUInt32LE(6, 28); attr.writeUInt32LE(8, 32); attr[38] = 1;
    subs.push(attr);
    // Pointers.
    let offset = pageSize;
    const ptrs = [];
    for (let i = subs.length - 1; i >= 0; i--) { offset -= subs[i].length; subs[i].copy(page, offset); ptrs[i] = [offset, subs[i].length]; }
    page.writeUInt16LE(subs.length, 16 + 4);
    ptrs.forEach(([o, l], i) => { const p = 16 + 8 + i * 12; page.writeUInt32LE(o, p); page.writeUInt32LE(l, p + 4); page[p + 8] = 0; page[p + 9] = 0; });
    const data = Buffer.alloc(pageSize);
    data.writeUInt16LE(256, 16); data.writeUInt16LE(2, 18);
    Buffer.from('Karim').copy(data, 24); data.writeDoubleLE(88.5, 30);
    Buffer.from('Salma').copy(data, 24 + 14); data.writeDoubleLE(NaN, 30 + 14);
    return new Uint8Array(Buffer.concat([Buffer.from(b), page, data]));
}

const xdrInt = (v) => { const b = Buffer.alloc(4); b.writeInt32BE(v); return b; };
const xdrDouble = (v) => { const b = Buffer.alloc(8); b.writeDoubleBE(v); return b; };
const charsxp = (s) => Buffer.concat([xdrInt(9 | (s === null ? 0 : (1 << 12) * 8)), xdrInt(s === null ? -1 : Buffer.byteLength(s)), s === null ? Buffer.alloc(0) : Buffer.from(s)]);
const symbol = (name) => Buffer.concat([xdrInt(1), charsxp(name)]);
const strvec = (list, attrs) => Buffer.concat([xdrInt(16 | (attrs ? 0x200 : 0)), xdrInt(list.length), ...list.map(charsxp), attrs || Buffer.alloc(0)]);
const intvec = (list, attrs) => Buffer.concat([xdrInt(13 | (attrs ? 0x200 : 0)), xdrInt(list.length), ...list.map(xdrInt), attrs || Buffer.alloc(0)]);
const dblvec = (list, attrs) => Buffer.concat([xdrInt(14 | (attrs ? 0x200 : 0)), xdrInt(list.length), ...list.map(xdrDouble), attrs || Buffer.alloc(0)]);
const pairlist = (entries) => Buffer.concat([...entries.map(([tag, value]) => Buffer.concat([xdrInt(2 | 0x400), symbol(tag), value])), xdrInt(254)]);

/** The serialization of a data frame with a factor column, a double column and a character column. */
export function rFrameBody(head = true) {
    const factor = intvec([1, 2, 1], pairlist([['levels', strvec(['a', 'b'])], ['class', strvec(['factor'])]]));
    const attrs = pairlist([['names', strvec(['grp', 'x', 'label'])], ['class', strvec(['data.frame'])], ['row.names', intvec([-2147483648, -3])]]);
    const frame = Buffer.concat([xdrInt(19 | 0x200), xdrInt(3), factor, dblvec([1.5, 2.5, NaN]), strvec(['u', 'v', 'w']), attrs]);
    const header = head ? Buffer.concat([Buffer.from('X\n'), xdrInt(3), xdrInt(0x040401), xdrInt(0x030500), xdrInt(5), Buffer.from('UTF-8')]) : Buffer.alloc(0);
    return Buffer.concat([header, frame]);
}

export const rdsGzip = () => new Uint8Array(zlib.gzipSync(rFrameBody()));

export function rdataGzip() {
    const header = Buffer.concat([Buffer.from('RDX3\nX\n'), xdrInt(3), xdrInt(0x040401), xdrInt(0x030500), xdrInt(5), Buffer.from('UTF-8')]);
    const frame = rFrameBody(false);
    const list = Buffer.concat([xdrInt(2 | 0x400), symbol('df'), frame, xdrInt(2 | 0x400), symbol('n'), dblvec([42]), xdrInt(254)]);
    return new Uint8Array(zlib.gzipSync(Buffer.concat([header, list])));
}

/** ORC: uncompressed footer with a struct of (id bigint, name string), 2 rows and one stripe. */
export function orcBytes() {
    const varint = (v) => { const out = []; let x = v; while (x >= 128) { out.push((x & 127) | 128); x = Math.floor(x / 128); } out.push(x); return Buffer.from(out); };
    const field = (n, wire, body) => Buffer.concat([varint(n * 8 + wire), body]);
    const vi = (n, v) => field(n, 0, varint(v));
    const ld = (n, b) => field(n, 2, Buffer.concat([varint(b.length), b]));
    const typeStruct = Buffer.concat([vi(1, 12), ld(2, Buffer.from([1, 2])), ld(3, Buffer.from('id')), ld(3, Buffer.from('name'))]);
    const stripe = Buffer.concat([vi(1, 3), vi(2, 0), vi(3, 40), vi(4, 20), vi(5, 2)]);
    const footer = Buffer.concat([vi(1, 3), vi(2, 100), ld(3, stripe), ld(4, typeStruct), ld(4, vi(1, 4)), ld(4, vi(1, 7)), ld(5, Buffer.concat([ld(1, Buffer.from('writer')), ld(2, Buffer.from('test'))])), vi(6, 2), vi(8, 10000)]);
    const ps = Buffer.concat([vi(1, footer.length), vi(2, 0), vi(3, 262144), ld(8000, Buffer.from('ORC'))]);
    return new Uint8Array(Buffer.concat([Buffer.from('ORC'), Buffer.alloc(100), footer, ps, Buffer.from([ps.length])]));
}

export function duckBytes() {
    const w = new W(true);
    w.pad(8).str('DUCK', 4).u64(64).pad(32).str('v1.1.3', 32).str('19864453f7', 32).pad(4096 - 108);
    return w.done();
}

/** Access (Jet 4) with one catalog page owned by page 2 holding two rows with names "Customers" and "MSysObjects". */
export function jetBytes(accdb = false) {
    const pageSize = 4096;
    const file = Buffer.alloc(pageSize * 4);
    Buffer.from([0, 1, 0, 0]).copy(file, 0);
    Buffer.from(accdb ? 'Standard ACE DB' : 'Standard Jet DB').copy(file, 4);
    file[0x14] = accdb ? 2 : 1;
    const page = Buffer.alloc(pageSize);
    page[0] = 1; page[1] = 1; page.writeUInt32LE(2, 4);
    const rows = [];
    for (const name of ['Customers', 'MSysObjects']) {
        const nameBytes = Buffer.from(name, 'utf16le');
        const fixed = Buffer.alloc(8);
        const cols = 3;
        const nullBytes = 1;
        const body = Buffer.concat([Buffer.from([cols, 0]), fixed, nameBytes]);
        const eod = body.length;
        const tail = Buffer.alloc(2 + 2 + 2 + nullBytes);
        tail.writeUInt16LE(eod, 0); // EOD
        tail.writeUInt16LE(2 + fixed.length, 2); // var 0 offset
        tail.writeUInt16LE(1, 4); // var count
        rows.push(Buffer.concat([body, tail]));
    }
    page.writeUInt16LE(rows.length, 12);
    let end = pageSize;
    rows.forEach((r, i) => { end -= r.length; r.copy(page, end); page.writeUInt16LE(end, 14 + i * 2); });
    page.copy(file, pageSize * 3);
    return new Uint8Array(file);
}
