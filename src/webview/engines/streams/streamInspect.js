/* Generic binary inspector for bin, dat, dic and dump: magic-byte identification against a list of known signatures, size,
 * entropy, the share of printable bytes, text strings and the first bytes. Returns the small-format viewer model
 * { title, rows, tables, notes } (see miscBytes.js). Nothing is guessed: a file with no known signature is reported as
 * unidentified, and plain text is reported as text. Every file is hostile input: only the first MiB is scanned for entropy,
 * only the first 4 MiB for strings, and the string list is capped.
 * No DOM. Loaded as a classic script (window.UVStreamInspect) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../misc/miscBytes.js'));
    else root.UVStreamInspect = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_STRINGS = 200;
    const MIN_STRING = 6;
    const ENTROPY_WINDOW = 1048576;
    const STRING_WINDOW = 4 * 1048576;
    const TEXT_WINDOW = 65536;

    const ascii = (s) => Array.from(s, (c) => c.charCodeAt(0));
    const hexBytes = (s) => s.match(/../g).map((h) => parseInt(h, 16));

    /** [name, offset, bytes, extra check (optional)]. More specific signatures come first. */
    const SIGNATURES = [
        ['PNG image', 0, hexBytes('89504e470d0a1a0a')],
        ['JPEG image', 0, hexBytes('ffd8ff')],
        ['GIF image', 0, ascii('GIF8')],
        ['TIFF image (little-endian)', 0, hexBytes('49492a00')],
        ['TIFF image (big-endian)', 0, hexBytes('4d4d002a')],
        ['Windows icon', 0, hexBytes('00000100')],
        ['Windows cursor', 0, hexBytes('00000200')],
        ['WebP image', 0, ascii('RIFF'), (b) => B.ascii(b, 8, 12) === 'WEBP'],
        ['WAVE audio', 0, ascii('RIFF'), (b) => B.ascii(b, 8, 12) === 'WAVE'],
        ['AVI video', 0, ascii('RIFF'), (b) => B.ascii(b, 8, 12) === 'AVI '],
        ['RIFF container', 0, ascii('RIFF')],
        ['AIFF audio', 0, ascii('FORM'), (b) => /^AIF[FC]$/.test(B.ascii(b, 8, 12))],
        ['MIDI music', 0, ascii('MThd')],
        ['FLAC audio', 0, ascii('fLaC')],
        ['Ogg container', 0, ascii('OggS')],
        ['MP3 audio with ID3 tag', 0, ascii('ID3')],
        ['MP4 or QuickTime media', 4, ascii('ftyp')],
        ['QuickTime movie', 4, ascii('moov')],
        ['Matroska or WebM media', 0, hexBytes('1a45dfa3')],
        ['Flash video', 0, hexBytes('464c5601')],
        ['MPEG program stream', 0, hexBytes('000001ba')],
        ['PDF document', 0, ascii('%PDF-')],
        ['PostScript document', 0, ascii('%!PS')],
        ['ZIP archive', 0, hexBytes('504b0304')],
        ['ZIP archive (empty)', 0, hexBytes('504b0506')],
        ['ZIP archive (spanned)', 0, hexBytes('504b0708')],
        ['gzip compressed data', 0, hexBytes('1f8b08')],
        ['bzip2 compressed data', 0, ascii('BZh')],
        ['XZ compressed data', 0, hexBytes('fd377a585a00')],
        ['Zstandard compressed data', 0, hexBytes('28b52ffd')],
        ['LZ4 frame', 0, hexBytes('04224d18')],
        ['lzip compressed data', 0, ascii('LZIP')],
        ['7-Zip archive', 0, hexBytes('377abcaf271c')],
        ['RAR archive', 0, ascii('Rar!')],
        ['Cabinet archive', 0, ascii('MSCF')],
        ['tar archive', 257, ascii('ustar')],
        ['ar archive or Debian package', 0, ascii('!<arch>\n')],
        ['RPM package', 0, hexBytes('edabeeda')],
        ['ISO 9660 disc image', 32769, ascii('CD001')],
        ['Git pack file', 0, ascii('PACK')],
        ['LUKS encrypted volume', 0, hexBytes('4c554b53babe')],
        ['SQLite 3 database', 0, ascii('SQLite format 3\u0000')],
        ['Parquet file', 0, ascii('PAR1')],
        ['Avro container', 0, hexBytes('4f626a01')],
        ['HDF5 file', 0, hexBytes('894844460d0a1a0a')],
        ['NumPy array', 0, hexBytes('934e554d5059')],
        ['GGUF model', 0, ascii('GGUF')],
        ['Microsoft Compound File (Office 97-2003, MSI)', 0, hexBytes('d0cf11e0a1b11ae1')],
        ['Windows executable (PE)', 0, ascii('MZ')],
        ['ELF executable or library', 0, hexBytes('7f454c46')],
        ['Mach-O executable (32-bit)', 0, hexBytes('feedface')],
        ['Mach-O executable (64-bit)', 0, hexBytes('feedfacf')],
        ['Mach-O executable (32-bit, byte-swapped)', 0, hexBytes('cefaedfe')],
        ['Mach-O executable (64-bit, byte-swapped)', 0, hexBytes('cffaedfe')],
        ['Java class file or universal Mach-O binary', 0, hexBytes('cafebabe')],
        ['WebAssembly module', 0, hexBytes('0061736d')],
        ['Dalvik executable', 0, ascii('dex\n')],
        ['Lua bytecode', 0, hexBytes('1b4c7561')],
        ['Windows shortcut', 0, hexBytes('4c0000000114020000000000c000000000000046')],
        ['Packet capture (pcap, little-endian)', 0, hexBytes('d4c3b2a1')],
        ['Packet capture (pcap, big-endian)', 0, hexBytes('a1b2c3d4')],
        ['Packet capture (pcap, nanosecond, little-endian)', 0, hexBytes('4d3cb2a1')],
        ['Packet capture (pcap, nanosecond, big-endian)', 0, hexBytes('a1b23c4d')],
        ['Packet capture (pcapng)', 0, hexBytes('0a0d0d0a')],
        ['OpenType font (CFF)', 0, ascii('OTTO')],
        ['TrueType font', 0, hexBytes('00010000')],
        ['TrueType collection', 0, ascii('ttcf')],
        ['WOFF font', 0, ascii('wOFF')],
        ['WOFF2 font', 0, ascii('wOF2')],
        ['PostgreSQL custom-format dump', 0, ascii('PGDMP')],
        ['Zlib stream', 0, [0x78], (b) => b.length > 1 && [0x01, 0x5e, 0x9c, 0xda].includes(b[1])],
        ['Intel HEX text', 0, ascii(':'), (b) => /^:[0-9A-Fa-f]{10}/.test(B.ascii(b, 0, 11))],
        ['Rich Text Format', 0, ascii('{\\rtf')],
        ['XML text', 0, ascii('<?xml')],
        ['PEM text', 0, ascii('-----BEGIN ')],
    ];

    function identify(bytes) {
        const hits = [];
        for (const [name, offset, magic, check] of SIGNATURES) {
            if (bytes.length < offset + magic.length) continue;
            let ok = true;
            for (let i = 0; i < magic.length; i++) if (bytes[offset + i] !== magic[i]) { ok = false; break; }
            if (ok && (!check || check(bytes))) hits.push(name);
        }
        // The generic RIFF line is only useful when no specific RIFF type matched.
        return hits.length > 1 ? hits.filter((n) => n !== 'RIFF container') : hits;
    }

    function entropy(bytes) {
        const n = bytes.length;
        if (!n) return 0;
        const counts = new Uint32Array(256);
        for (let i = 0; i < n; i++) counts[bytes[i]]++;
        let e = 0;
        for (let i = 0; i < 256; i++) if (counts[i]) { const p = counts[i] / n; e -= p * Math.log2(p); }
        return e;
    }

    const describeEntropy = (e) => (e < 1 ? 'almost constant data or padding' : e < 5 ? 'structured data or text' : e < 7.5 ? 'mixed or lightly packed data' : 'compressed, encrypted or random data');

    /** Printable ASCII runs of MIN_STRING or more bytes: [[offset, text]], at most MAX_STRINGS. */
    function findStrings(bytes) {
        const found = [];
        const limit = Math.min(bytes.length, STRING_WINDOW);
        let run = '';
        for (let i = 0; i <= limit && found.length < MAX_STRINGS; i++) {
            const c = i < limit ? bytes[i] : 0;
            if (c >= 32 && c < 127) run += String.fromCharCode(c);
            else { if (run.length >= MIN_STRING) found.push([String(i - run.length), B.clean(run, 200)]); run = ''; }
        }
        return found;
    }

    function inspect(bytes, name) {
        const m = B.model('File inspector');
        const sample = bytes.subarray(0, Math.min(bytes.length, TEXT_WINDOW));
        let printable = 0; let zeros = 0;
        for (let i = 0; i < sample.length; i++) {
            const c = sample[i];
            if (c === 0) zeros++;
            if ((c >= 32 && c < 127) || c === 9 || c === 10 || c === 13 || c >= 0x80) printable++;
        }
        const isText = sample.length > 0 && zeros === 0 && printable / sample.length > 0.95;
        const types = identify(bytes);
        const e = entropy(bytes.subarray(0, Math.min(bytes.length, ENTROPY_WINDOW)));
        m.rows.push(['File', name || ''], ['Size', B.formatBytes(bytes.length) + ' (' + bytes.length + ' bytes)'],
            ['Signature', types.length ? types.join('; ') : (bytes.length ? 'none of the known signatures matched' : 'the file is empty')],
            ['Looks like', bytes.length === 0 ? 'nothing (empty)' : isText ? 'text' : 'binary data'],
            ['Printable bytes in the first 64 KiB', sample.length ? Math.round((printable / sample.length) * 100) + ' %' : '0 %'],
            ['Entropy of the first 1 MiB', e.toFixed(2) + ' bits per byte (' + describeEntropy(e) + ')'],
            ['First bytes', B.hex(bytes, 0, Math.min(bytes.length, 32), ' ')]);
        const found = findStrings(bytes);
        B.addTable(m, 'Text strings', ['Offset', 'String'], found, found.length, 'Printable runs of ' + MIN_STRING + ' or more characters in the first 4 MiB, at most ' + MAX_STRINGS + '.');
        if (isText) m.notes.push('The content is plain text. The text editor shows it best; use Open as Text. This view does not guess what kind of text it is.');
        else if (!types.length && bytes.length) m.notes.push('The structure of this file is not decoded and no signature matched, so what it is stays unidentified. Open it as hex to read the bytes.');
        else if (types.length) m.notes.push('The signature names the container or format only. The content is not decoded here.');
        return m;
    }

    return { inspect, identify, entropy, findStrings, SIGNATURES };
});
