/* Storage-file readers: LevelDB tables (.sst) and the SQLite write-ahead log (-wal) and shared-memory index (-shm).
 * Each parser returns the model described in miscBytes.js. Nothing is executed or opened as a database: only headers,
 * block indexes, frame headers and checksums are read, and a part that is not read is labelled "not decoded".
 * Loaded as a classic script (window.UVMiscStore) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./miscBytes.js'));
    else root.UVMiscStore = factory(root.UVMiscBytes);
})(typeof self !== 'undefined' ? self : this, function (B) {
    'use strict';

    const MAX_BLOCKS = 200000;
    const MAX_ENTRIES = 5000000;
    const MAX_BLOCK_BYTES = 64 * 1024 * 1024;
    const LEVELDB_MAGIC = [0x57, 0xfb, 0x80, 0x8b, 0x24, 0x75, 0x47, 0xdb];
    const ROCKSDB_MAGIC = [0xf7, 0xcf, 0xf4, 0x85, 0xb7, 0x41, 0xe2, 0x88];

    /** Snappy block decompression with an output cap. Throws on any malformed element. */
    function snappy(src, limit) {
        const head = B.varint(src, 0);
        if (head.value > limit) throw new Error('A compressed block claims more than ' + B.formatBytes(limit) + '.');
        const out = new Uint8Array(head.value);
        let i = head.next;
        let o = 0;
        while (i < src.length && o < out.length) {
            const tag = src[i++];
            const kind = tag & 3;
            if (kind === 0) {
                let len = (tag >> 2) + 1;
                if (len > 60) {
                    const extra = len - 60;
                    if (i + extra > src.length) throw new RangeError('truncated');
                    len = 1;
                    for (let k = 0; k < extra; k++) len += src[i + k] * Math.pow(256, k);
                    i += extra;
                }
                if (i + len > src.length || o + len > out.length) throw new Error('A compressed block is damaged.');
                out.set(src.subarray(i, i + len), o);
                i += len; o += len;
            } else {
                let len; let offset;
                if (kind === 1) { len = 4 + ((tag >> 2) & 7); offset = ((tag >> 5) << 8) | src[i++]; } else if (kind === 2) { len = 1 + (tag >> 2); offset = src[i] | (src[i + 1] << 8); i += 2; } else { len = 1 + (tag >> 2); offset = (src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24)) >>> 0; i += 4; }
                if (offset === 0 || offset > o || o + len > out.length || i > src.length) throw new Error('A compressed block is damaged.');
                for (let k = 0; k < len; k++) { out[o] = out[o - offset]; o++; }
            }
        }
        if (o !== out.length) throw new Error('A compressed block is damaged.');
        return out;
    }

    /** The contents of the block at a handle, after removing the type byte and checksum. */
    function readBlock(bytes, offset, size) {
        if (offset + size + 5 > bytes.length) throw new RangeError('truncated');
        const type = bytes[offset + size];
        const raw = bytes.subarray(offset, offset + size);
        if (type === 0) return { data: raw, type };
        if (type === 1) return { data: snappy(raw, MAX_BLOCK_BYTES), type };
        throw new Error('A block uses compression type ' + type + ', which is not decoded.');
    }

    /** Walks the entries of a block (shared-prefix keys). visit(key, value) returns false to stop. */
    function walkBlock(data, visit) {
        if (data.length < 4) throw new RangeError('truncated');
        const restarts = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(data.length - 4, true);
        const limit = data.length - 4 - restarts * 4;
        if (limit < 0) throw new Error('A block index is damaged.');
        let p = 0;
        let key = new Uint8Array(0);
        while (p < limit) {
            const a = B.varint(data, p); const b = B.varint(data, a.next); const c = B.varint(data, b.next);
            const start = c.next;
            if (a.value > key.length || start + b.value + c.value > limit) throw new Error('A block entry is damaged.');
            const next = new Uint8Array(a.value + b.value);
            next.set(key.subarray(0, a.value));
            next.set(data.subarray(start, start + b.value), a.value);
            key = next;
            if (visit(key, data.subarray(start + b.value, start + b.value + c.value)) === false) return;
            p = start + b.value + c.value;
        }
    }

    function keyText(key) {
        let printable = key.length > 0;
        for (let i = 0; i < key.length && printable; i++) if (key[i] < 32 || key[i] > 126) printable = false;
        return printable ? B.clean(B.ascii(key, 0, key.length), 200) : '0x' + B.hex(key, 0, Math.min(key.length, 48)) + (key.length > 48 ? '...' : '');
    }

    function internalKey(key) {
        if (key.length < 8) return { user: key, type: -1, seq: 0 };
        const dv = new DataView(key.buffer, key.byteOffset, key.byteLength);
        const low = dv.getUint32(key.length - 8, true);
        const high = dv.getUint32(key.length - 4, true);
        return { user: key.subarray(0, key.length - 8), type: low & 255, seq: high * 16777216 + (low >>> 8) };
    }

    function parseSst(bytes) {
        const m = B.model('LevelDB table');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 48) throw new Error('The file is smaller than the 48-byte table footer.');
        const footer = bytes.length - 48;
        const magic = Array.from(bytes.subarray(bytes.length - 8));
        if (magic.every((v, i) => v === ROCKSDB_MAGIC[i])) {
            m.rows.push(['Format', 'RocksDB block-based table']);
            m.notes.push('This is a RocksDB table. Its footer layout differs from LevelDB, so the index and the entries are not decoded.');
            return m;
        }
        if (!magic.every((v, i) => v === LEVELDB_MAGIC[i])) throw new Error('The footer does not end with the LevelDB table signature. The file may be damaged or a different kind of table.');
        const meta = B.varint(bytes, footer); const metaSize = B.varint(bytes, meta.next);
        const index = B.varint(bytes, metaSize.next); const indexSize = B.varint(bytes, index.next);
        m.rows.push(['Format', 'LevelDB table (signature 0xdb4775248b80fb57)']);
        m.rows.push(['Index block', 'offset ' + index.value + ', ' + indexSize.value + ' bytes']);
        m.rows.push(['Metaindex block', 'offset ' + meta.value + ', ' + metaSize.value + ' bytes']);
        const metaNames = [];
        try {
            walkBlock(readBlock(bytes, meta.value, metaSize.value).data, (key) => { metaNames.push(B.clean(B.ascii(key, 0, key.length), 100)); return metaNames.length < 50; });
        } catch (error) {
            m.notes.push('The metaindex block was not read: ' + error.message);
        }
        if (metaNames.length) m.rows.push(['Meta blocks', metaNames.join(', ')]);

        const handles = [];
        const lastKeys = [];
        walkBlock(readBlock(bytes, index.value, indexSize.value).data, (key, value) => {
            const off = B.varint(value, 0); const size = B.varint(value, off.next);
            handles.push([off.value, size.value]);
            lastKeys.push(key.slice());
            return handles.length < MAX_BLOCKS;
        });
        m.rows.push(['Data blocks', String(handles.length)]);

        const compression = { 0: 0, 1: 0 };
        const sample = [];
        let entries = 0; let puts = 0; let deletes = 0; let stopped = false; let firstKey = null; let lastKey = null;
        let valueBytes = 0;
        for (const [off, size] of handles) {
            if (stopped) break;
            const block = readBlock(bytes, off, size);
            compression[block.type]++;
            walkBlock(block.data, (key, value) => {
                if (entries >= MAX_ENTRIES) { stopped = true; return false; }
                const ik = internalKey(key);
                if (ik.type === 1) puts++; else if (ik.type === 0) deletes++;
                valueBytes += value.length;
                if (firstKey === null) firstKey = ik.user.slice();
                lastKey = ik.user.slice();
                if (sample.length < B.MAX_ROWS) sample.push([String(entries + 1), keyText(ik.user), ik.type === 1 ? 'put' : ik.type === 0 ? 'delete' : 'unknown', String(ik.seq), String(value.length)]);
                entries++;
                return true;
            });
        }
        m.rows.push(['Entries', String(entries) + (stopped ? ' (counting stopped at the limit)' : '')]);
        m.rows.push(['Puts and deletes', puts + ' puts, ' + deletes + ' deletes']);
        m.rows.push(['Value bytes', B.formatBytes(valueBytes)]);
        m.rows.push(['Block compression', compression[0] + ' stored, ' + compression[1] + ' Snappy']);
        if (firstKey) m.rows.push(['Smallest key', keyText(firstKey)]);
        if (lastKey) m.rows.push(['Largest key', keyText(lastKey)]);
        B.addTable(m, 'Entries', ['#', 'Key', 'Kind', 'Sequence', 'Value bytes'], sample, entries);
        m.notes.push('Values are not decoded. The checksum of each block is not verified.');
        return m;
    }

    // ---- SQLite write-ahead log -----------------------------------------------------------------------------------

    function walChecksum(bytes, start, end, big, seed) {
        let s1 = seed[0]; let s2 = seed[1];
        const dv = B.view(bytes);
        for (let i = start; i + 8 <= end; i += 8) {
            const x0 = dv.getUint32(i, !big); const x1 = dv.getUint32(i + 4, !big);
            s1 = (s1 + x0 + s2) >>> 0;
            s2 = (s2 + x1 + s1) >>> 0;
        }
        return [s1, s2];
    }

    function parseWal(bytes) {
        const m = B.model('SQLite write-ahead log');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length === 0) { m.notes.push('The log is empty. SQLite keeps an empty log when every change has been written to the database file.'); return m; }
        if (bytes.length < 32) throw new Error('The file is smaller than the 32-byte log header.');
        const dv = B.view(bytes);
        const magic = dv.getUint32(0);
        if (magic !== 0x377f0682 && magic !== 0x377f0683) throw new Error('The header does not start with the SQLite log signature.');
        const big = (magic & 1) === 1;
        const version = dv.getUint32(4); let pageSize = dv.getUint32(8);
        if (pageSize === 1) pageSize = 65536;
        const salt1 = dv.getUint32(16); const salt2 = dv.getUint32(20);
        const headerOk = (() => { const c = walChecksum(bytes, 0, 24, big, [0, 0]); return c[0] === dv.getUint32(24) && c[1] === dv.getUint32(28); })();
        m.rows.push(['Checksum byte order', big ? 'big-endian' : 'little-endian']);
        m.rows.push(['Format version', String(version)]);
        m.rows.push(['Page size', pageSize + ' bytes']);
        m.rows.push(['Checkpoint sequence', String(dv.getUint32(12))]);
        m.rows.push(['Salt', B.hex32(salt1) + ' ' + B.hex32(salt2)]);
        m.rows.push(['Header checksum', headerOk ? 'matches' : 'does not match']);
        if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0) throw new Error('The page size ' + pageSize + ' is not valid, so the frames cannot be located.');
        const frameSize = 24 + pageSize;
        const whole = Math.floor((bytes.length - 32) / frameSize);
        const partial = bytes.length - 32 - whole * frameSize;
        let seed = walChecksum(bytes, 0, 24, big, [0, 0]);
        let valid = 0; let commits = 0; let lastCommitSize = 0; const pages = new Set(); const rows = [];
        for (let f = 0; f < whole; f++) {
            const at = 32 + f * frameSize;
            const saltOk = dv.getUint32(at + 8) === salt1 && dv.getUint32(at + 12) === salt2;
            let c = walChecksum(bytes, at, at + 8, big, seed);
            c = walChecksum(bytes, at + 24, at + frameSize, big, c);
            const sumOk = c[0] === dv.getUint32(at + 16) && c[1] === dv.getUint32(at + 20);
            const ok = saltOk && sumOk && headerOk;
            const page = dv.getUint32(at); const size = dv.getUint32(at + 4);
            if (rows.length < B.MAX_ROWS) rows.push([String(f + 1), String(page), size ? 'commit, database is ' + size + ' pages' : '', saltOk ? 'matches' : 'differs', sumOk ? 'matches' : 'differs']);
            if (!ok) break;
            seed = c;
            valid++;
            pages.add(page);
            if (size) { commits++; lastCommitSize = size; }
        }
        m.rows.push(['Frames in the file', String(whole)]);
        m.rows.push(['Valid frames', valid + ' (a reader stops at the first frame that fails its salt or checksum)']);
        m.rows.push(['Commits', String(commits)]);
        m.rows.push(['Distinct pages changed', String(pages.size)]);
        if (lastCommitSize) m.rows.push(['Database size after the last commit', lastCommitSize + ' pages (' + B.formatBytes(lastCommitSize * pageSize) + ')']);
        if (partial) m.rows.push(['Trailing bytes', partial + ' bytes after the last whole frame']);
        B.addTable(m, 'Frames', ['Frame', 'Page', 'Commit', 'Salt', 'Checksum'], rows, whole);
        m.notes.push('The page contents are not decoded.');
        return m;
    }

    function parseShm(bytes) {
        const m = B.model('SQLite shared-memory index');
        m.rows.push(['File size', B.formatBytes(bytes.length)]);
        if (bytes.length < 136) throw new Error('The file is smaller than the 136 bytes of index headers.');
        const dv = B.view(bytes);
        const little = dv.getUint32(0, true) === 3007000;
        if (!little && dv.getUint32(0, false) !== 3007000) throw new Error('The index version is not 3007000, so this is not a SQLite WAL index.');
        const u32 = (o) => dv.getUint32(o, little);
        const header = (o) => {
            let pageSize = dv.getUint16(o + 14, little);
            if (pageSize === 1) pageSize = 65536;
            return { version: u32(o), change: u32(o + 8), init: bytes[o + 12], big: bytes[o + 13], pageSize, maxFrame: u32(o + 16), pages: u32(o + 20), salt: B.hex32(u32(o + 32)) + ' ' + B.hex32(u32(o + 36)) };
        };
        const a = header(0); const b = header(48);
        m.rows.push(['Byte order of this machine when written', little ? 'little-endian' : 'big-endian']);
        m.rows.push(['Version', String(a.version)]);
        m.rows.push(['Change counter', String(a.change)]);
        m.rows.push(['Initialised', a.init ? 'yes' : 'no']);
        m.rows.push(['Log checksum byte order', a.big ? 'big-endian' : 'little-endian']);
        m.rows.push(['Page size', a.pageSize + ' bytes']);
        m.rows.push(['Last valid frame', String(a.maxFrame)]);
        m.rows.push(['Database size', a.pages + ' pages']);
        m.rows.push(['Salt', a.salt]);
        m.rows.push(['The two header copies', a.change === b.change && a.maxFrame === b.maxFrame && a.salt === b.salt ? 'agree' : 'differ (a writer was interrupted or is active)']);
        m.rows.push(['Frames copied to the database', String(u32(96))]);
        m.rows.push(['Read marks', [0, 1, 2, 3, 4].map((i) => String(u32(100 + i * 4))).join(', ')]);
        m.rows.push(['Backfill attempted up to frame', String(u32(128))]);
        m.notes.push('The frame hash tables that follow the headers are not decoded.');
        return m;
    }

    return { parseSst, parseWal, parseShm, snappy };
});
