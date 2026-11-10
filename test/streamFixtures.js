// Small byte builders shared by the stream tests (unit and browser). Everything is generated; no personal data.
const { gzipSync } = require('node:zlib');

const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? Array.from(Buffer.from(p, 'latin1')) : Array.from(p))));
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le32 = (n) => be32(n).reverse();
const le16 = (n) => [n & 255, (n >>> 8) & 255];
const be16 = (n) => [(n >>> 8) & 255, n & 255];

function ihexLine(address, type, data) {
    const rec = [data.length, address >> 8, address & 255, type, ...data];
    const sum = rec.reduce((a, b) => a + b, 0) & 255;
    return ':' + [...rec, (256 - sum) & 255].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

function srecLine(type, addressBytes, data) {
    const body = [addressBytes.length + data.length + 1, ...addressBytes, ...data];
    const sum = ~body.reduce((a, b) => a + b, 0) & 255;
    return 'S' + type + [...body, sum].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
}

const intelHex = () => [ihexLine(0, 4, [0, 0]), ihexLine(0x100, 0, [1, 2, 3, 4]), ihexLine(0x104, 0, [5, 6]), ihexLine(0x200, 0, [9]), ihexLine(0, 5, [0, 0, 1, 0]), ihexLine(0, 1, [])].join('\r\n') + '\r\n';

const srecord = () => [srecLine(0, [0, 0], Array.from(Buffer.from('demo'))), srecLine(1, [0x10, 0], [1, 2, 3]), srecLine(1, [0x10, 3], [4]), srecLine(9, [0x10, 0], [])].join('\n') + '\n';

/** A dns query for example.com type A as a UDP payload. */
const dnsQuery = () => [0x12, 0x34, 0x01, 0, 0, 1, 0, 0, 0, 0, 0, 0, 7, ...Buffer.from('example'), 3, ...Buffer.from('com'), 0, 0, 1, 0, 1];

function ethernetIpv4(proto, l4) {
    const total = 20 + l4.length;
    return [2, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1, 0x08, 0x00, 0x45, 0, ...be16(total), 0, 0, 0, 0, 64, proto, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2, ...l4];
}

const tcpSyn = () => [...be16(40000), ...be16(443), 0, 0, 0, 1, 0, 0, 0, 0, 0x50, 0x02, 0xff, 0xff, 0, 0, 0, 0];
const udpDns = () => { const q = dnsQuery(); return [...be16(50000), ...be16(53), ...be16(8 + q.length), 0, 0, ...q]; };
const icmpEcho = () => [8, 0, 0, 0, 0, 1, 0, 1];
const arpRequest = () => [2, 0, 0, 0, 0, 2, 255, 255, 255, 255, 255, 255, 0x08, 0x06, 0, 1, 8, 0, 6, 4, 0, 1, 2, 0, 0, 0, 0, 2, 10, 0, 0, 2, 0, 0, 0, 0, 0, 0, 10, 0, 0, 9];

function pcap(frames) {
    // classic little-endian file: the magic is stored as d4 c3 b2 a1
    const out = [];
    out.push(0xd4, 0xc3, 0xb2, 0xa1, ...le16(2), ...le16(4), ...le32(0), ...le32(0), ...le32(65535), ...le32(1));
    frames.forEach((f, i) => out.push(...le32(1700000000 + i), ...le32(250000), ...le32(f.length), ...le32(f.length), ...f));
    return Uint8Array.from(out);
}

function pcapng(frames) {
    const block = (type, body) => { const pad = (4 - (body.length % 4)) % 4; const total = 12 + body.length + pad; return [...le32(type), ...le32(total), ...body, ...new Array(pad).fill(0), ...le32(total)]; };
    const out = [...block(0x0a0d0d0a, [...le32(0x1a2b3c4d), ...le16(1), ...le16(0), ...new Array(8).fill(255)]), ...block(1, [...le16(1), ...le16(0), ...le32(65535)])];
    frames.forEach((f, i) => {
        const ticks = BigInt(1700000000 + i) * 1000000n + 250000n;
        out.push(...block(6, [...le32(0), ...le32(Number(ticks >> 32n)), ...le32(Number(ticks & 0xffffffffn)), ...le32(f.length), ...le32(f.length), ...f]));
    });
    return Uint8Array.from(out);
}

const frames = () => [ethernetIpv4(6, tcpSyn()), ethernetIpv4(17, udpDns()), ethernetIpv4(1, icmpEcho()), arpRequest()];

const varint = (n) => { const out = []; let v = BigInt(n); do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v); return out; };
const pbField = (number, wire, payload) => [...varint((number << 3) | wire), ...(wire === 2 ? varint(payload.length) : []), ...payload];
const pbMessage = () => Uint8Array.from([...pbField(1, 0, varint(150)), ...pbField(2, 2, Array.from(Buffer.from('testing'))), ...pbField(3, 2, pbField(1, 0, varint(5)).concat(pbField(2, 0, varint(300)))), ...pbField(4, 5, [0, 0, 0x80, 0x3f]), ...pbField(5, 1, [0, 0, 0, 0, 0, 0, 0xf0, 0x3f])]);

const msgpackSample = () => Uint8Array.from([0x83, 0xa4, ...Buffer.from('name'), 0xa2, ...Buffer.from('uv'), 0xa4, ...Buffer.from('list'), 0x93, 1, 0xcd, 0x01, 0x00, 0xc3, 0xa4, ...Buffer.from('when'), 0xd6, 0xff, ...be32(1700000000)]);

const gzipSample = (text) => new Uint8Array(gzipSync(Buffer.from(text), { level: 9 }));

function pcmSine(seconds, rate) {
    const n = Math.floor(seconds * rate);
    const out = new Uint8Array(n * 2);
    const dv = new DataView(out.buffer);
    for (let i = 0; i < n; i++) dv.setInt16(i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 20000), true);
    return out;
}

module.exports = { bytes, ihexLine, srecLine, intelHex, srecord, pcap, pcapng, frames, ethernetIpv4, udpDns, dnsQuery, pbMessage, pbField, varint, msgpackSample, gzipSample, pcmSine, le32, be32 };
