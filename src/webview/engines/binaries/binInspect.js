/* Generic inspector for binary files of an unknown type: magic byte identification, size, overall and per-block
 * entropy, and the printable strings (ASCII and UTF-16 little endian). Pure; window.UVBinInspect or require. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./binUtil.js'));
    else root.UVBinInspect = factory(root.UVBinUtil);
})(typeof self !== 'undefined' ? self : this, function (U) {
    'use strict';

    /** [signature as hex, offset, name]. The first match wins, so longer signatures come before shorter ones. */
    const MAGIC = [
        ['89504e470d0a1a0a', 0, 'PNG image'], ['ffd8ff', 0, 'JPEG image'], ['474946383961', 0, 'GIF image'], ['474946383761', 0, 'GIF image'],
        ['25504446', 0, 'PDF document'], ['504b0304', 0, 'ZIP archive (also Office, JAR, APK and similar)'], ['504b0506', 0, 'ZIP archive (empty)'],
        ['1f8b08', 0, 'gzip compressed data'], ['425a68', 0, 'bzip2 compressed data'], ['fd377a585a00', 0, 'XZ compressed data'], ['377abcaf271c', 0, '7-Zip archive'],
        ['526172211a07', 0, 'RAR archive'], ['7573746172', 257, 'tar archive'], ['53514c69746520666f726d6174203300', 0, 'SQLite 3 database'],
        ['7f454c46', 0, 'ELF executable or library'], ['cafebabe', 0, 'Java class file or Mach-O universal binary'], ['feedface', 0, 'Mach-O (32-bit)'], ['feedfacf', 0, 'Mach-O (64-bit)'],
        ['cefaedfe', 0, 'Mach-O (32-bit, little endian)'], ['cffaedfe', 0, 'Mach-O (64-bit, little endian)'], ['0061736d', 0, 'WebAssembly module'], ['6465780a', 0, 'Android DEX'],
        ['4d5a', 0, 'DOS or Windows executable (MZ)'], ['d0cf11e0a1b11ae1', 0, 'OLE compound file (old Office, MSI, thumbs)'], ['7b5c72746631', 0, 'RTF document'],
        ['52494646', 0, 'RIFF container (WAV, AVI, WebP)'], ['494433', 0, 'MP3 audio with ID3 tag'], ['4f676753', 0, 'Ogg container'], ['664c6143', 0, 'FLAC audio'],
        ['66747970', 4, 'MP4 or QuickTime container'], ['1a45dfa3', 0, 'Matroska or WebM container'], ['49492a00', 0, 'TIFF image (little endian)'], ['4d4d002a', 0, 'TIFF image (big endian)'],
        ['424d', 0, 'BMP image'], ['00000100', 0, 'ICO icon'], ['38425053', 0, 'Photoshop document'], ['28b52ffd', 0, 'Zstandard compressed data'], ['04224d18', 0, 'LZ4 frame'],
        ['2d2d2d2d2d424547494e', 0, 'PEM text (key or certificate)'], ['50415231', 0, 'Parquet file'], ['4152524f5731', 0, 'Arrow IPC file'], ['4f626a01', 0, 'Avro container'],
        ['894844460d0a1a0a', 0, 'HDF5 data'], ['934e554d5059', 0, 'NumPy array (.npy)'], ['1b4c7561', 0, 'Lua bytecode'], ['50414348', 0, 'Git pack file'],
        ['d4c3b2a1', 0, 'pcap capture (little endian)'], ['a1b2c3d4', 0, 'pcap capture (big endian)'], ['0a0d0d0a', 0, 'pcapng capture'], ['4c0000000114020000000000c000000000000046', 0, 'Windows shortcut (.lnk)'],
        ['efbbbf', 0, 'UTF-8 text with byte order mark'], ['fffe', 0, 'UTF-16 little endian text'], ['feff', 0, 'UTF-16 big endian text'], ['3c3f786d6c', 0, 'XML text'], ['2321', 0, 'Script (starts with #!)'],
        ['7801', 0, 'zlib compressed data'], ['789c', 0, 'zlib compressed data'], ['78da', 0, 'zlib compressed data'],
    ];
    const LIMITS = { scanBytes: 64 * 1024 * 1024, strings: 20000, stringLength: 400, blocks: 256 };

    const HEX = '0123456789abcdef';
    function hexAt(bytes, offset, count) {
        let s = '';
        for (let i = 0; i < count && offset + i < bytes.length; i++) s += HEX[bytes[offset + i] >> 4] + HEX[bytes[offset + i] & 15];
        return s;
    }

    /** The name of the first matching signature, or null. */
    function identify(bytes) {
        for (const [sig, offset, name] of MAGIC) {
            if (hexAt(bytes, offset, sig.length / 2) === sig) return name;
        }
        const head = bytes.subarray(0, Math.min(bytes.length, 512));
        let text = head.length > 0;
        for (let i = 0; i < head.length; i++) if (head[i] === 0 || (head[i] < 9) || (head[i] > 13 && head[i] < 32 && head[i] !== 27)) { text = false; break; }
        return text ? 'Plain text (no binary signature)' : null;
    }

    /** Entropy (bits per byte) for up to 256 equal blocks across the file. */
    function entropyBlocks(bytes) {
        if (!bytes.length) return { blockSize: 0, values: [] };
        const blockSize = Math.max(256, Math.ceil(bytes.length / LIMITS.blocks));
        const values = [];
        for (let o = 0; o < bytes.length; o += blockSize) values.push(U.entropy(bytes.subarray(o, Math.min(bytes.length, o + blockSize))));
        return { blockSize, values };
    }

    /** Printable strings of at least minLength characters: ASCII runs and UTF-16LE runs (letters with zero high bytes). */
    function extractStrings(bytes, minLength) {
        const min = Math.max(3, minLength || 4);
        const end = Math.min(bytes.length, LIMITS.scanBytes);
        const out = [];
        let start = -1;
        const flush = (i) => {
            if (start >= 0 && i - start >= min && out.length < LIMITS.strings) out.push({ offset: start, encoding: 'ASCII', text: asciiSlice(bytes, start, Math.min(i, start + LIMITS.stringLength)) });
            start = -1;
        };
        for (let i = 0; i < end; i++) {
            const b = bytes[i];
            if ((b >= 0x20 && b < 0x7f) || b === 9) { if (start < 0) start = i; } else flush(i);
        }
        flush(end);
        let wide = -1;
        const flushWide = (i) => {
            if (wide >= 0 && (i - wide) / 2 >= min && out.length < LIMITS.strings) {
                let s = '';
                for (let k = wide; k < Math.min(i, wide + LIMITS.stringLength * 2); k += 2) s += String.fromCharCode(bytes[k]);
                out.push({ offset: wide, encoding: 'UTF-16', text: s });
            }
            wide = -1;
        };
        for (let i = 0; i + 1 < end; i += 1) {
            const lo = bytes[i];
            if (((lo >= 0x20 && lo < 0x7f) || lo === 9) && bytes[i + 1] === 0 && (wide < 0 || (i - wide) % 2 === 0)) {
                if (wide < 0) wide = i;
                i++;
            } else if (wide >= 0) { flushWide(i); }
        }
        flushWide(end);
        out.sort((a, b) => a.offset - b.offset);
        return { strings: out, truncated: out.length >= LIMITS.strings, scanned: end, partial: bytes.length > end };
    }

    function asciiSlice(bytes, from, to) {
        let s = '';
        for (let i = from; i < to; i++) s += String.fromCharCode(bytes[i]);
        return s;
    }

    function analyze(bytes, minLength) {
        const blocks = entropyBlocks(bytes);
        return { size: bytes.length, magic: identify(bytes), entropy: U.entropy(bytes.subarray(0, Math.min(bytes.length, LIMITS.scanBytes))), blocks, ...extractStrings(bytes, minLength) };
    }

    return { identify, entropyBlocks, extractStrings, analyze, MAGIC, LIMITS };
});
