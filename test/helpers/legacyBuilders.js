/* Builders for small hand-made legacy fixtures: a compound file (CFB), a MOBI book, a PowerPoint stream and Snappy chunks. */
const FREE = 0xffffffff;
const END = 0xfffffffe;
const FATSECT = 0xfffffffd;

const u16 = (n) => [n & 255, (n >> 8) & 255];
const u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

/** entries: [{ name, data? (Uint8Array), children? (entries) }]; every stream uses regular 512-byte sectors (the mini cutoff is 0). */
function buildCfb(entries) {
    const flat = [{ name: 'Root Entry', type: 5, children: entries, data: new Uint8Array(0) }];
    const queue = [flat[0]];
    while (queue.length) {
        const parent = queue.shift();
        for (const child of parent.children || []) {
            child.type = child.children ? 1 : 2;
            child.data = child.data || new Uint8Array(0);
            flat.push(child);
            queue.push(child);
        }
    }
    flat.forEach((e, i) => { e.index = i; });
    const dirSectors = Math.ceil(flat.length / 4);
    let next = 1 + dirSectors;
    for (const e of flat) {
        if (e.type === 2 && e.data.length > 0) { e.start = next; next += Math.ceil(e.data.length / 512); } else e.start = END;
    }
    const total = next;
    if (total > 128) throw new Error('fixture too large for one FAT sector');
    const fat = new Array(128).fill(FREE);
    fat[0] = FATSECT;
    for (let d = 0; d < dirSectors; d++) fat[1 + d] = d + 1 < dirSectors ? 2 + d : END;
    for (const e of flat) if (e.type === 2 && e.data.length > 0) {
        const count = Math.ceil(e.data.length / 512);
        for (let k = 0; k < count; k++) fat[e.start + k] = k + 1 < count ? e.start + k + 1 : END;
    }
    const header = new Array(512).fill(0);
    header.splice(0, 8, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
    header.splice(24, 2, ...u16(0x3e)); header.splice(26, 2, ...u16(3)); header.splice(28, 2, ...u16(0xfffe));
    header.splice(30, 2, ...u16(9)); header.splice(32, 2, ...u16(6));
    header.splice(44, 4, ...u32(1)); header.splice(48, 4, ...u32(1)); header.splice(56, 4, ...u32(0));
    header.splice(60, 4, ...u32(END)); header.splice(68, 4, ...u32(END));
    for (let i = 0; i < 109; i++) header.splice(76 + i * 4, 4, ...u32(i === 0 ? 0 : FREE));
    const dir = new Uint8Array(dirSectors * 512);
    const dv = new DataView(dir.buffer);
    for (const e of flat) {
        const base = e.index * 128;
        for (let c = 0; c < e.name.length; c++) dv.setUint16(base + c * 2, e.name.charCodeAt(c), true);
        dv.setUint16(base + 64, (e.name.length + 1) * 2, true);
        dir[base + 66] = e.type; dir[base + 67] = 1;
        dv.setUint32(base + 68, FREE, true); dv.setUint32(base + 72, FREE, true); dv.setUint32(base + 76, FREE, true);
        dv.setUint32(base + 116, e.start, true); dv.setUint32(base + 120, e.data.length, true);
    }
    for (const parent of flat) {
        const kids = parent.children || [];
        if (kids.length === 0) continue;
        new DataView(dir.buffer).setUint32(parent.index * 128 + 76, kids[0].index, true);
        kids.forEach((k, i) => { if (i + 1 < kids.length) new DataView(dir.buffer).setUint32(k.index * 128 + 72, kids[i + 1].index, true); });
    }
    const out = new Uint8Array(512 * (total + 1));
    out.set(header, 0);
    const fatBytes = new Uint8Array(512);
    fat.forEach((n, i) => new DataView(fatBytes.buffer).setUint32(i * 4, n, true));
    out.set(fatBytes, 512);
    out.set(dir, 1024);
    for (const e of flat) if (e.type === 2 && e.data.length > 0) out.set(e.data, (e.start + 1) * 512);
    return out;
}

const utf16 = (s) => { const b = new Uint8Array(s.length * 2); for (let i = 0; i < s.length; i++) { b[i * 2] = s.charCodeAt(i) & 255; b[i * 2 + 1] = s.charCodeAt(i) >> 8; } return b; };
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Outlook message with unicode string properties, one recipient and attachments. */
function buildMsg(props, attachments) {
    const entries = Object.entries(props).map(([tag, value]) => ({ name: '__substg1.0_' + tag + '001F', data: utf16(value + '\0') }));
    entries.push({ name: '__properties_version1.0', data: new Uint8Array(32) });
    entries.push({ name: '__recip_version1.0_#00000000', children: [{ name: '__substg1.0_3001001F', data: utf16('Rita\0') }, { name: '__substg1.0_39FE001F', data: utf16('rita@example.invalid\0') }] });
    (attachments || []).forEach((a, i) => entries.push({ name: '__attach_version1.0_#0000000' + i, children: [{ name: '__substg1.0_3707001F', data: utf16(a.name + '\0') }, { name: '__substg1.0_37010102', data: a.data }] }));
    return buildCfb(entries);
}

/** One PowerPoint record. */
function record(type, instance, version, body) {
    return Uint8Array.from([...u16((instance << 4) | version), ...u16(type), ...u32(body.length), ...body]);
}
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

function pptStream(slides, notes) {
    const list = (instance, items) => record(0x0ff0, instance, 0xf, concat(...items.flatMap((s) => [
        record(0x03f3, 0, 0, new Uint8Array(20)),
        ...s.map(([type, text, bytes]) => concat(record(0x0f9f, 0, 0, Uint8Array.from(u32(type))), bytes ? record(0x0fa8, 0, 0, ascii(text)) : record(0x0fa0, 0, 0, utf16(text)))),
    ])));
    const doc = record(0x03e8, 0, 0xf, concat(list(0, slides), list(2, notes)));
    return doc;
}

/** MOBI book: PalmDB header, record 0 (PalmDOC + MOBI header + EXTH author + name), then one text record. compression 1 = none, 2 = PalmDOC (literals only). */
function buildMobi(text, compression, opts) {
    const o = opts || {};
    const textBytes = ascii(text);
    const author = ascii('Ada Writer');
    const exthBody = concat(Uint8Array.from([...u32(100).reverse(), ...u32(8 + author.length).reverse()]), author);
    const exth = concat(ascii('EXTH'), Uint8Array.from([...u32(12 + exthBody.length).reverse(), ...u32(1).reverse()]), exthBody);
    const name = ascii('Name');
    const fixed = new Uint8Array(16 + 232);
    const v = new DataView(fixed.buffer);
    v.setUint16(0, compression); v.setUint32(4, textBytes.length); v.setUint16(8, 1); v.setUint16(10, 4096); v.setUint16(12, o.encrypted ? 2 : 0);
    fixed.set(ascii('MOBI'), 16);
    v.setUint32(20, 232); v.setUint32(28, 65001); v.setUint32(84, 16 + 232 + exth.length); v.setUint32(88, name.length); v.setUint32(128, 0x40);
    const rec0 = concat(fixed, exth, name);
    const records = [rec0, textBytes];
    const head = new Uint8Array(78 + records.length * 8 + 2);
    const hd = new DataView(head.buffer);
    hd.setUint16(76, records.length);
    let offset = head.length;
    records.forEach((r, i) => { hd.setUint32(78 + i * 8, offset); offset += r.length; });
    return concat(head, ...records);
}

/** Snappy block holding the bytes as literals. */
function snappyLiteral(data) {
    const out = [];
    let n = data.length;
    do { out.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0)); n >>= 7; } while (n > 0);
    for (let i = 0; i < data.length; i += 60) {
        const chunk = data.subarray(i, i + 60);
        out.push((chunk.length - 1) << 2, ...chunk);
    }
    return Uint8Array.from(out);
}

module.exports = { buildCfb, buildMsg, pptStream, buildMobi, snappyLiteral, record, concat, utf16, ascii, u32, u16 };
