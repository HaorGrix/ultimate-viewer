/* Opens password-protected zip archives: traditional ZipCrypto and WinZip AES (AE-1 and AE-2, 128, 192 and 256 bit).
 *
 * The central directory is read here (a zip library would return the encrypted bytes as if they were data). Every
 * encrypted entry is decrypted and a new plain zip is written around the same compressed data, so the normal archive
 * viewer opens it. The password is checked on the first (smallest) encrypted entry: ZipCrypto by its check byte and
 * then the CRC-32 of the unpacked data, WinZip AES by its two-byte verifier and the HMAC over the entry. A later
 * entry that does not decrypt with the same password ends in a message.
 *
 * Not supported, and reported as such: zip64 archives, and the "strong encryption" of PKWARE (certificates, RC2, 3DES).
 *
 * Usage: const unlocker = UVCryptoZip.open(bytes);
 *        const plain = await unlocker.unlock(password, { onProgress });
 * Loaded as a classic script (window.UVCryptoZip) and in Node for tests. Needs UVCryptoCore.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cryptoCore.js'));
    else root.UVCryptoZip = factory(root.UVCryptoCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const { CryptoError, LIMITS } = Core;
    const damaged = () => new CryptoError('damaged', 'This archive is damaged.');
    const FLAG_ENCRYPTED = 0x0001;
    const FLAG_DESCRIPTOR = 0x0008;
    const FLAG_STRONG = 0x0040;
    const METHOD_AES = 99;
    const SLICE = 1024 * 1024;

    let crcTable = null;

    function table() {
        if (!crcTable) {
            crcTable = new Uint32Array(256);
            for (let n = 0; n < 256; n++) {
                let c = n;
                for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
                crcTable[n] = c >>> 0;
            }
        }
        return crcTable;
    }

    function crc32(data, seed) {
        const crcTable = table();
        let c = ~(seed || 0) >>> 0;
        for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]) & 0xff] ^ (c >>> 8);
        return ~c >>> 0;
    }

    // ------------------------------------------------------------------ central directory

    function parseDirectory(bytes) {
        if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw damaged();
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let end = -1;
        for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
            if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
        }
        if (end < 0) throw damaged();
        const count = view.getUint16(end + 10, true);
        let at = view.getUint32(end + 16, true);
        if (count === 0xffff || at === 0xffffffff) throw new CryptoError('unsupported', 'This archive uses the zip64 format with a password, which Ultimate Viewer cannot open yet.');
        if (count > LIMITS.maxEntries) throw new CryptoError('too-large', 'This archive has too many files to open with a password here.');
        const entries = [];
        let total = 0;
        for (let n = 0; n < count; n++) {
            if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw damaged();
            const nameLength = view.getUint16(at + 28, true);
            const extraLength = view.getUint16(at + 30, true);
            const commentLength = view.getUint16(at + 32, true);
            if (at + 46 + nameLength + extraLength + commentLength > bytes.length) throw damaged();
            const entry = {
                flags: view.getUint16(at + 8, true),
                method: view.getUint16(at + 10, true),
                time: view.getUint16(at + 12, true),
                date: view.getUint16(at + 14, true),
                crc: view.getUint32(at + 16, true),
                csize: view.getUint32(at + 20, true),
                usize: view.getUint32(at + 24, true),
                internal: view.getUint16(at + 36, true),
                external: view.getUint32(at + 38, true),
                offset: view.getUint32(at + 42, true),
                name: bytes.subarray(at + 46, at + 46 + nameLength),
                extra: bytes.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength),
            };
            if (entry.csize === 0xffffffff || entry.usize === 0xffffffff || entry.offset === 0xffffffff) {
                throw new CryptoError('unsupported', 'This archive uses the zip64 format with a password, which Ultimate Viewer cannot open yet.');
            }
            total += entry.usize;
            if (total > LIMITS.maxTotalBytes) throw new CryptoError('too-large', 'This archive is too large to open with a password here.');
            if (entry.offset + 30 > bytes.length || view.getUint32(entry.offset, true) !== 0x04034b50) throw damaged();
            const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
            if (start + entry.csize > bytes.length) throw damaged();
            entry.data = bytes.subarray(start, start + entry.csize);
            entries.push(entry);
            at += 46 + nameLength + extraLength + commentLength;
        }
        return entries;
    }

    /** The WinZip AES extra field (id 0x9901), or null. */
    function aesField(entry) {
        const view = new DataView(entry.extra.buffer, entry.extra.byteOffset, entry.extra.byteLength);
        for (let at = 0; at + 4 <= entry.extra.length;) {
            const id = view.getUint16(at, true);
            const size = view.getUint16(at + 2, true);
            if (at + 4 + size > entry.extra.length) throw damaged();
            if (id === 0x9901) {
                if (size !== 7 || view.getUint16(at + 4, true) > 2 || view.getUint16(at + 4, true) < 1 || entry.extra[at + 6] !== 0x41 || entry.extra[at + 7] !== 0x45) throw damaged();
                const strength = entry.extra[at + 8];
                if (strength < 1 || strength > 3) throw damaged();
                return { version: view.getUint16(at + 4, true), keyBytes: 8 + 8 * strength, saltBytes: 4 + 4 * strength, method: view.getUint16(at + 9, true) };
            }
            at += 4 + size;
        }
        return null;
    }

    // ------------------------------------------------------------------ the two schemes

    function zipCryptoKeys(passwordBytes) {
        const keys = new Uint32Array([0x12345678, 0x23456789, 0x34567890]);
        const crc = table();
        // One CRC-32 step with the register kept as is (no inversion), which is what the ZipCrypto key update uses.
        const update = (c) => {
            keys[0] = crc[(keys[0] ^ c) & 0xff] ^ (keys[0] >>> 8);
            keys[1] = (Math.imul((keys[1] + (keys[0] & 0xff)) >>> 0, 134775813) + 1) >>> 0;
            keys[2] = crc[(keys[2] ^ (keys[1] >>> 24)) & 0xff] ^ (keys[2] >>> 8);
        };
        for (const c of passwordBytes) update(c);
        return { keys, update };
    }

    /** Fast ZipCrypto decryption of `data` (12-byte header included). Returns the decrypted bytes and the check byte. */
    function zipCryptoDecrypt(passwordBytes, data) {
        const state = zipCryptoKeys(passwordBytes);
        const keys = state.keys;
        const out = new Uint8Array(data.length);
        for (let i = 0; i < data.length; i++) {
            const t = (keys[2] | 2) >>> 0;
            const c = data[i] ^ ((Math.imul(t, t ^ 1) >>> 8) & 0xff);
            out[i] = c;
            state.update(c);
        }
        return out;
    }

    function decryptZipCrypto(entry, passwordBytes) {
        if (entry.data.length < 12) throw damaged();
        const decrypted = zipCryptoDecrypt(passwordBytes, entry.data);
        const check = decrypted[11];
        const byCrc = entry.crc >>> 24;
        const byTime = entry.time >>> 8;
        const matches = entry.flags & FLAG_DESCRIPTOR ? check === byTime || check === byCrc : check === byCrc;
        if (!matches) return null;
        return { data: decrypted.subarray(12), method: entry.method, crc: entry.crc };
    }

    async function decryptWinZip(entry, field, passwordBytes) {
        const { keyBytes, saltBytes } = field;
        if (entry.data.length < saltBytes + 2 + 10) throw damaged();
        const salt = entry.data.subarray(0, saltBytes);
        const verifier = entry.data.subarray(saltBytes, saltBytes + 2);
        const encrypted = entry.data.subarray(saltBytes + 2, entry.data.length - 10);
        const authCode = entry.data.subarray(entry.data.length - 10);
        const material = await Core.pbkdf2('SHA-1', passwordBytes, salt, 1000, 2 * keyBytes + 2);
        const encKey = material.subarray(0, keyBytes);
        const authKey = material.subarray(keyBytes, 2 * keyBytes);
        if (!Core.equalBytes(material.subarray(2 * keyBytes), verifier)) return null;
        const mac = await Core.hmac('SHA-1', authKey, encrypted);
        if (!Core.equalBytes(mac.subarray(0, 10), authCode)) throw new CryptoError('damaged', 'The password is right, but this file in the archive has been changed or damaged.');
        const plain = new Uint8Array(encrypted);
        const aes = Core.createAesEncryptor(encKey);
        for (let at = 0; at < plain.length; at += SLICE) {
            aes.applyWinZipCounter(plain.subarray(at, Math.min(at + SLICE, plain.length)), at / 16);
            if (plain.length > 4 * SLICE) await Core.pause();
        }
        Core.wipe(material);
        return { data: plain, method: field.method, crc: field.version === 1 ? entry.crc : 0 };
    }

    // ------------------------------------------------------------------ writing the plain zip

    function writeZip(parts) {
        const chunks = [];
        const central = [];
        let offset = 0;
        for (const p of parts) {
            const local = new Uint8Array(30 + p.name.length);
            const lv = new DataView(local.buffer);
            lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, p.flags, true); lv.setUint16(8, p.method, true);
            lv.setUint16(10, p.time, true); lv.setUint16(12, p.date, true); lv.setUint32(14, p.crc, true);
            lv.setUint32(18, p.data.length, true); lv.setUint32(22, p.usize, true); lv.setUint16(26, p.name.length, true);
            local.set(p.name, 30);
            const record = new Uint8Array(46 + p.name.length);
            const cv = new DataView(record.buffer);
            cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, p.flags, true);
            cv.setUint16(10, p.method, true); cv.setUint16(12, p.time, true); cv.setUint16(14, p.date, true); cv.setUint32(16, p.crc, true);
            cv.setUint32(20, p.data.length, true); cv.setUint32(24, p.usize, true); cv.setUint16(28, p.name.length, true);
            cv.setUint16(36, p.internal, true); cv.setUint32(38, p.external, true); cv.setUint32(42, offset, true);
            record.set(p.name, 46);
            chunks.push(local, p.data);
            central.push(record);
            offset += local.length + p.data.length;
        }
        const directory = Core.concat(...central);
        const end = new Uint8Array(22);
        const ev = new DataView(end.buffer);
        ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, parts.length, true); ev.setUint16(10, parts.length, true);
        ev.setUint32(12, directory.length, true); ev.setUint32(16, offset, true);
        return Core.concat(...chunks, directory, end);
    }

    // ------------------------------------------------------------------ entry point

    /** Checks the CRC-32 of an unpacked entry, to rule out a ZipCrypto check byte that matched by chance. */
    async function verifyCrc(result, entry) {
        if (result.crc === 0 && entry.usize !== 0) return true;
        let unpacked;
        if (result.method === 0) unpacked = result.data;
        else if (result.method === 8) {
            try {
                unpacked = await Core.inflateRaw(result.data, entry.usize, LIMITS.maxTotalBytes, typeof JSZip !== 'undefined' ? JSZip : undefined);
            } catch {
                return false;
            }
        } else return true;
        return crc32(unpacked) === result.crc;
    }

    /**
     * Reads the directory of an encrypted zip. Throws a CryptoError for zip64, unsupported encryption or damage.
     * @param {Uint8Array} bytes
     */
    function open(bytes) {
        if (bytes.length > LIMITS.maxInputBytes) throw new CryptoError('too-large', 'This archive is too large to open with a password here.');
        const entries = parseDirectory(bytes);
        const locked = entries.filter((e) => e.flags & FLAG_ENCRYPTED);
        if (locked.length === 0) throw damaged();
        for (const e of locked) {
            if (e.flags & FLAG_STRONG) throw new CryptoError('unsupported', 'This archive uses a strong-encryption method that Ultimate Viewer cannot open. Extract it with the app that made it.');
            if (e.method === METHOD_AES && !aesField(e)) throw damaged();
        }
        const order = locked.slice().sort((a, b) => a.csize - b.csize);

        return {
            count: locked.length,
            /**
             * @param {string} password
             * @param {{ onProgress?: (fraction: number) => void }} [hooks]
             * @returns {Promise<Uint8Array>} a plain zip
             */
            async unlock(password, hooks) {
                const onProgress = hooks && hooks.onProgress;
                const passwordBytes = Core.utf8(password);
                try {
                    const done = new Map();
                    for (let i = 0; i < order.length; i++) {
                        const entry = order[i];
                        const field = entry.method === METHOD_AES ? aesField(entry) : null;
                        const result = field ? await decryptWinZip(entry, field, passwordBytes) : decryptZipCrypto(entry, passwordBytes);
                        if (!result || (i === 0 && !field && !(await verifyCrc(result, entry)))) {
                            throw i === 0
                                ? new CryptoError('wrong-password', 'The password is incorrect. Try again.')
                                : new CryptoError('unsupported', 'Some files in this archive use a different password, so the archive cannot be opened here.');
                        }
                        done.set(entry, result);
                        if (onProgress) onProgress((i + 1) / order.length);
                        await Core.pause();
                    }
                    const parts = entries.map((entry) => {
                        const result = done.get(entry);
                        const keepName = entry.flags & 0x0800;
                        return {
                            name: entry.name,
                            flags: keepName,
                            method: result ? result.method : entry.method,
                            time: entry.time,
                            date: entry.date,
                            crc: result ? result.crc : entry.crc,
                            usize: entry.usize,
                            internal: entry.internal,
                            external: entry.external,
                            data: result ? result.data : entry.data,
                        };
                    });
                    return writeZip(parts);
                } finally {
                    Core.wipe(passwordBytes);
                }
            },
        };
    }

    return { open, crc32, parseDirectory };
});
