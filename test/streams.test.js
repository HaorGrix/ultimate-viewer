import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('./streamFixtures.js');
const Inspect = require('../src/webview/engines/streams/streamInspect.js');
const Records = require('../src/webview/engines/streams/streamRecords.js');
const Msgpack = require('../src/webview/engines/streams/streamMsgpack.js');
const Protobuf = require('../src/webview/engines/streams/streamProtobuf.js');
const Pcap = require('../src/webview/engines/streams/streamPcap.js');
const Pcm = require('../src/webview/engines/streams/streamPcm.js');
const Compressed = require('../src/webview/engines/streams/streamCompressed.js');
const Dump = require('../src/webview/engines/streams/streamDump.js');

const value = (m, label) => (m.rows.find((r) => r[0] === label) || [])[1];
const enc = (s) => new TextEncoder().encode(s);

/** Every strict prefix must parse or throw an Error; it must never hang or throw a non-Error. */
function survivesTruncation(parse, bytes, step = 1) {
    for (let n = 0; n < bytes.length; n += step) {
        try { parse(bytes.subarray(0, n)); } catch (e) { expect(e).toBeInstanceOf(Error); }
    }
}

describe('inspector (bin, dat, dic, dump)', () => {
    it('names known signatures and reports facts', () => {
        const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, ...enc('IHDRabcdef')]);
        const m = Inspect.inspect(png, 'x.bin');
        expect(value(m, 'Signature')).toBe('PNG image');
        expect(value(m, 'Looks like')).toBe('binary data');
        expect(m.tables[0].rows.some((r) => r[1] === 'IHDRabcdef')).toBe(true);
    });
    it('tells RIFF types apart and never lists the generic line beside a specific one', () => {
        const wav = Uint8Array.from([...enc('RIFF'), 0, 0, 0, 0, ...enc('WAVEfmt ')]);
        expect(Inspect.identify(wav)).toEqual(['WAVE audio']);
    });
    it('finds offset signatures and ignores short files', () => {
        const tar = new Uint8Array(300); tar.set(enc('ustar'), 257);
        expect(Inspect.identify(tar)).toContain('tar archive');
        expect(Inspect.identify(new Uint8Array(3))).toEqual([]);
    });
    it('says text is text and does not guess', () => {
        const m = Inspect.inspect(enc('hello world, plain words\n'.repeat(20)), 'words.dic');
        expect(value(m, 'Looks like')).toBe('text');
        expect(m.notes.join(' ')).toMatch(/plain text/);
        expect(value(m, 'Signature')).toMatch(/none of the known/);
    });
    it('handles empty input and random data', () => {
        expect(value(Inspect.inspect(new Uint8Array(0), 'e'), 'Looks like')).toMatch(/empty/);
        const random = Uint8Array.from({ length: 4096 }, (_, i) => (i * 2654435761) >>> 24);
        expect(Inspect.entropy(random)).toBeGreaterThan(7);
        expect(Inspect.entropy(new Uint8Array(100))).toBe(0);
    });
    it('caps the string list', () => {
        const many = enc('abcdefg\u0000'.repeat(1000));
        expect(Inspect.inspect(many, 'm').tables[0].rows.length).toBe(200);
    });
});

describe('Intel HEX and S-record', () => {
    it('reads ranges, byte count and entry point', () => {
        const m = Records.parseHexFile(enc(F.intelHex()));
        expect(value(m, 'Data bytes')).toBe('7');
        expect(value(m, 'Address ranges')).toBe('2');
        expect(value(m, 'Checksum errors')).toBe('0');
        expect(value(m, 'Entry point')).toBe('EIP 0x00000100');
        expect(m.tables[0].rows[0]).toEqual(['0x00000100', '0x00000105', '6']);
    });
    it('reports a wrong checksum and a missing end record', () => {
        const text = F.intelHex().replace(/:04010000010203040+?\r?\n?/, '').replace('\r\n:00000001FF', '');
        const bad = F.ihexLine(0x300, 0, [1]).slice(0, -2) + '00\r\n';
        const m = Records.parseHexFile(enc(':020000040000FA\r\n' + bad));
        expect(value(m, 'Checksum errors')).toBe('1');
        expect(m.notes.join(' ')).toMatch(/no end-of-file/);
        expect(text.length).toBeGreaterThan(0);
    });
    it('reads Motorola S-records and their checksums', () => {
        const m = Records.parseHexFile(enc(F.srecord()));
        expect(m.title).toMatch(/S-record/);
        expect(value(m, 'Data bytes')).toBe('4');
        expect(value(m, 'Address ranges')).toBe('1');
        expect(value(m, 'Entry point')).toBe('0x00001000');
        expect(value(m, 'Header text')).toBe('demo');
        const lines = F.srecord().split('\n');
        lines[1] = lines[1].slice(0, -1) + (lines[1].endsWith('0') ? '1' : '0');
        const broken = Records.parseHexFile(enc(lines.join('\n')));
        expect(Number(value(broken, 'Checksum errors'))).toBeGreaterThan(0);
    });
    it('flags overlapping writes and malformed lines', () => {
        const text = [F.ihexLine(0, 0, [1, 2, 3]), F.ihexLine(2, 0, [9, 9]), 'garbage', ':0100', F.ihexLine(0, 1, [])].join('\n');
        const m = Records.parseHexFile(enc(text));
        expect(value(m, 'Overlapping bytes')).toBe('1');
        expect(value(m, 'Other errors')).toBe('2');
    });
    it('refuses other content and survives truncation', () => {
        expect(() => Records.parseHexFile(enc('not a hex file'))).toThrow(/does not start/);
        expect(() => Records.parseHexFile(enc(':'))).toThrow();
        survivesTruncation(Records.parseHexFile, enc(F.intelHex()));
        survivesTruncation(Records.parseHexFile, enc(F.srecord()));
    });
});

describe('MessagePack', () => {
    it('decodes a map with nested values and a timestamp', () => {
        const m = Msgpack.parseMsgpack(F.msgpackSample());
        const paths = Object.fromEntries(m.tables[0].rows.map((r) => [r[0], r.slice(1)]));
        expect(paths['$.name']).toEqual(['str', 'uv']);
        expect(paths['$.list[1]']).toEqual(['uint16', '256']);
        expect(paths['$.list[2]']).toEqual(['bool', 'true']);
        expect(paths['$.when'][0]).toBe('ext -1 (timestamp)');
        expect(paths['$.when'][1]).toBe('2023-11-14T22:13:20 UTC');
    });
    it('names application ext types and keeps 64-bit integers exact', () => {
        const m = Msgpack.parseMsgpack(Uint8Array.from([0x92, 0xd4, 5, 9, 0xcf, 255, 255, 255, 255, 255, 255, 255, 255]));
        expect(m.tables[0].rows[1][1]).toBe('ext 5 (application-defined)');
        expect(m.tables[0].rows[2][2]).toBe('18446744073709551615');
    });
    it('refuses a container that claims more items than bytes remain', () => {
        expect(() => Msgpack.parseMsgpack(Uint8Array.from([0xdd, 0xff, 0xff, 0xff, 0xff, 1]))).toThrow(/too few bytes/);
    });
    it('stops at the depth cap instead of recursing', () => {
        const deep = new Uint8Array(2000).fill(0x91);
        const m = Msgpack.parseMsgpack(deep);
        expect(m.notes.join(' ')).toMatch(/deeper than 32/);
        expect(m.tables[0].rows.length).toBeLessThanOrEqual(34);
    });
    it('caps the number of rows', () => {
        const big = new Uint8Array(30010); big[0] = 0xdd; big[1] = 0; big[2] = 0; big[3] = 0x75; big[4] = 0x30;
        const m = Msgpack.parseMsgpack(big);
        expect(m.tables[0].rows.length).toBe(20000);
    });
    it('reports empty, the unused byte, and truncation', () => {
        expect(() => Msgpack.parseMsgpack(new Uint8Array(0))).toThrow(/empty/);
        expect(() => Msgpack.parseMsgpack(Uint8Array.from([0xc1]))).toThrow(/never used/);
        const m = Msgpack.parseMsgpack(F.msgpackSample().subarray(0, 12));
        expect(m.notes.join(' ')).toMatch(/middle of a value/);
        survivesTruncation(Msgpack.parseMsgpack, F.msgpackSample());
    });
});

describe('Protocol Buffers', () => {
    it('shows field numbers, wire types, text and nested guesses', () => {
        const m = Protobuf.parseProtobuf(F.pbMessage());
        const rows = Object.fromEntries(m.tables[0].rows.map((r) => [r[0], r.slice(1)]));
        expect(rows['1'][0]).toBe('varint');
        expect(rows['1'][1]).toMatch(/^150 /);
        expect(rows['2'][0]).toBe('length-delimited, text guess');
        expect(rows['2'][1]).toMatch(/testing/);
        expect(rows['3'][0]).toBe('length-delimited, nested message guess');
        expect(rows['3.2'][1]).toMatch(/^300/);
        expect(rows['4'][1]).toMatch(/float 1$/);
        expect(rows['5'][1]).toMatch(/double 1$/);
    });
    it('rejects bytes that are not a message', () => {
        expect(() => Protobuf.parseProtobuf(Uint8Array.from([0x0a, 0x7f, 1]))).toThrow(/valid Protocol Buffers/);
        expect(() => Protobuf.parseProtobuf(Uint8Array.from([0x00]))).toThrow();
        expect(() => Protobuf.parseProtobuf(new Uint8Array(0))).toThrow(/empty/);
        expect(() => Protobuf.parseProtobuf(new Uint8Array(12).fill(0xff))).toThrow();
    });
    it('marks repeated fields and survives truncation', () => {
        const rep = Uint8Array.from([0x08, 1, 0x08, 2]);
        expect(Protobuf.parseProtobuf(rep).tables[0].rows.map((r) => r[0])).toEqual(['1#1', '1#2']);
        survivesTruncation(Protobuf.parseProtobuf, F.pbMessage());
    });
    it('stops nesting at the depth limit', () => {
        let inner = [0x08, 0x01];
        for (let i = 0; i < 12; i++) inner = [0x0a, inner.length, ...inner];
        const m = Protobuf.parseProtobuf(Uint8Array.from(inner));
        expect(m.tables[0].rows.some((r) => r[1].endsWith('bytes'))).toBe(true);
    });
});

describe('pcap and pcapng', () => {
    for (const [name, build] of [['pcap', F.pcap], ['pcapng', F.pcapng]]) {
        it(name + ': summarises Ethernet, IPv4, TCP, UDP, DNS, ICMP and ARP', () => {
            const m = Pcap.parsePcap(build(F.frames()));
            expect(value(m, 'Packets')).toBe('4');
            const rows = m.tables[0].rows;
            expect(rows[0].slice(3)).toEqual(['TCP', '10.0.0.1:40000', '10.0.0.2:443', 'SYN']);
            expect(rows[1].slice(3)).toEqual(['DNS', '10.0.0.1:50000', '10.0.0.2:53', 'query A example.com']);
            expect(rows[2].slice(3)).toEqual(['ICMP', '10.0.0.1', '10.0.0.2', 'echo request']);
            expect(rows[3][3]).toBe('ARP');
            expect(rows[3][6]).toBe('who has 10.0.0.9? tell 10.0.0.2');
            expect(rows[0][1]).toMatch(/^2023-11-14 22:13:2\d\.\d{6}$/);
        });
        it(name + ': survives truncation at every length', () => {
            survivesTruncation(Pcap.parsePcap, build(F.frames()));
        });
    }
    it('reports a capture cut inside a packet', () => {
        const file = F.pcap(F.frames());
        const m = Pcap.parsePcap(file.subarray(0, file.length - 5));
        expect(m.notes.join(' ')).toMatch(/cut short/);
    });
    it('lists only the first 500 packets but counts all', () => {
        const many = F.pcap(Array.from({ length: 700 }, () => F.frames()[3]));
        const m = Pcap.parsePcap(many);
        expect(m.tables[0].rows.length).toBe(500);
        expect(value(m, 'Packets')).toBe('700');
    });
    it('stops at an impossible packet length', () => {
        const file = F.pcap(F.frames());
        const dv = new DataView(file.buffer);
        dv.setUint32(24 + 8, 0x7fffffff, true);
        expect(Pcap.parsePcap(file).notes.join(' ')).toMatch(/impossible length/);
    });
    it('rejects other files and a bad pcapng byte-order marker', () => {
        expect(() => Pcap.parsePcap(enc('this is not a capture file'))).toThrow(/signature/);
        const ng = F.pcapng(F.frames()); ng[8] = 0;
        expect(() => Pcap.parsePcap(ng)).toThrow(/byte-order/);
    });
    it('formats IPv6 and bounds DNS pointer loops', () => {
        expect(Pcap.ipv6(Uint8Array.from([0x20, 1, 0xd, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), 0)).toBe('2001:db8::1');
        const loop = Uint8Array.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0xc0, 12, 0, 1, 0, 1, 0]);
        expect(Pcap.dnsQuestion(loop, 0, loop.length)).toBe('');
    });
});

describe('raw PCM', () => {
    it('describes frames and duration under the assumptions', () => {
        const d = Pcm.describe(88200, { rate: 44100, channels: 1, bits: 16 });
        expect(d.frames).toBe(44100);
        expect(d.seconds).toBe(1);
        expect(Pcm.describe(88201, { rate: 44100, channels: 1, bits: 16 }).leftover).toBe(1);
        expect(Pcm.describe(88200, { rate: 44100, channels: 2, bits: 16 }).seconds).toBe(0.5);
    });
    it('falls back to defaults for invalid settings', () => {
        expect(Pcm.normalise({ rate: -5, channels: 99, bits: 7 })).toEqual(Pcm.DEFAULTS);
        expect(Pcm.normalise({ rate: 8000, channels: 2, bits: 8 })).toEqual({ rate: 8000, channels: 2, bits: 8 });
    });
    it('draws peaks that follow the signal and builds a valid WAV', () => {
        const data = F.pcmSine(0.1, 8000);
        const peaks = Pcm.peaks(data, { rate: 8000, channels: 1, bits: 16 }, 50);
        expect(peaks.length).toBe(50);
        expect(Math.max(...peaks.map((p) => p[1]))).toBeGreaterThan(0.5);
        expect(Math.min(...peaks.map((p) => p[0]))).toBeLessThan(-0.5);
        const wav = Pcm.toWav(data, { rate: 8000, channels: 1, bits: 16 });
        expect(String.fromCharCode(...wav.subarray(0, 4))).toBe('RIFF');
        expect(new DataView(wav.buffer).getUint32(24, true)).toBe(8000);
        expect(wav.length).toBe(44 + data.length);
    });
    it('handles empty and tiny input', () => {
        expect(Pcm.toWav(new Uint8Array(1), { bits: 16 })).toBeNull();
        expect(Pcm.peaks(new Uint8Array(0), {}, 10)).toEqual([]);
        expect(Pcm.sample(Uint8Array.from([0]), 0, 8)).toBe(-1);
    });
});

describe('gzip, deflate and lzma', () => {
    it('reads the gzip header and checks CRC and size against the content', () => {
        const text = 'hello streams\n'.repeat(50);
        const file = F.gzipSample(text);
        const m = Compressed.gzipModel(file, enc(text), null);
        expect(value(m, 'CRC-32 check')).toBe('matches');
        expect(value(m, 'Size check')).toBe('matches');
        expect(value(m, 'Compression method')).toBe('deflate');
        expect(value(m, 'Compression level')).toBe('slowest compression');
    });
    it('reports a mismatch and a name field', () => {
        const file = F.gzipSample('abc');
        const m = Compressed.gzipModel(file, enc('abd'), null);
        expect(value(m, 'CRC-32 check')).toBe('does not match');
        const named = Uint8Array.from([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 3, ...enc('a.txt'), 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        expect(value(Compressed.gzipModel(named, null, 'not unpacked'), 'Stored file name')).toBe('a.txt');
    });
    it('rejects bad gzip headers and survives truncation', () => {
        expect(() => Compressed.gzipModel(enc('not gzip at all'), null, null)).toThrow(/signature/);
        expect(() => Compressed.gzipModel(Uint8Array.from([0x1f, 0x8b, 7, 0, 0, 0, 0, 0, 0, 0]), null, null)).toThrow(/method 7/);
        const named = Uint8Array.from([0x1f, 0x8b, 8, 8, 0, 0, 0, 0, 0, 3, ...enc('a.txt'), 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        survivesTruncation((b) => Compressed.gzipModel(b, null, 'x'), named);
        survivesTruncation((b) => Compressed.gzipModel(b, null, 'x'), F.gzipSample('hello'));
    });
    it('computes the standard CRC-32', () => {
        expect(Compressed.crc32(enc('123456789'))).toBe(0xcbf43926);
    });
    it('identifies zlib and raw deflate without decoding them', () => {
        const z = Compressed.deflateModel(Uint8Array.from([0x78, 0x9c, 3, 0, 0, 0, 0, 1]));
        expect(value(z, 'Looks like')).toMatch(/zlib/);
        expect(value(z, 'Compression level')).toBe('default');
        const raw = Compressed.deflateModel(Uint8Array.from([0x05, 0x00, 0x00]));
        expect(value(raw, 'First block type')).toMatch(/fixed|stored|dynamic/);
        expect(raw.notes.join(' ')).toMatch(/not decoded/);
        expect(Compressed.deflateModel(Uint8Array.from([0x07, 1])).notes.join(' ')).toMatch(/reserved/);
        expect(() => Compressed.deflateModel(new Uint8Array(0))).toThrow(/empty/);
    });
    it('reads the LZMA-alone header and says the rest is not decoded', () => {
        const header = Uint8Array.from([0x5d, 0, 0, 0x10, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 2, 3]);
        const m = Compressed.lzmaModel(header);
        expect(value(m, 'Literal context bits (lc)')).toBe('3');
        expect(value(m, 'Position bits (pb)')).toBe('2');
        expect(value(m, 'Uncompressed size')).toMatch(/unknown/);
        expect(m.notes.join(' ')).toMatch(/not decoded/);
        expect(value(Compressed.lzmaModel(enc('short')), 'Looks like')).toMatch(/not valid/);
        survivesTruncation(Compressed.lzmaModel, header);
    });
});

describe('byte preview helpers', () => {
    it('makes hex lines and printable text, and pages up to 1 MB', () => {
        expect(Dump.hexLines(enc('AB'), 0, 2)).toMatch(/^00000000 {2}41 42 +AB$/);
        expect(Dump.textOf(Uint8Array.from([65, 0, 66]), 0, 3)).toBe('A·B');
        expect(Dump.pageCount(0)).toBe(1);
        expect(Dump.pageCount(5 * 1048576)).toBe(Dump.LIMIT / Dump.PAGE);
    });
});
