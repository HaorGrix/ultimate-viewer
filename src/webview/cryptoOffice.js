/* Opens password-protected Word, Excel and PowerPoint files (Office 2007 and later, [MS-OFFCRYPTO]).
 *
 * An encrypted file is an old-style compound file ("CFB") holding two streams: EncryptionInfo (how it was locked) and
 * EncryptedPackage (the zip package, encrypted). Two schemes exist:
 *   - Agile (Office 2010 and later, version 4.4): iterated hash of the password (spinCount, default 100,000), AES-CBC,
 *     package encrypted in 4096-byte segments, and an HMAC over the whole stream that is checked here.
 *   - Standard (Office 2007, version 3.2 or 4.2): 50,000 SHA-1 rounds, AES-ECB over the whole package.
 * Other schemes (RC4, external providers, MD5 hashes) are reported as unsupported.
 *
 * Usage: const unlocker = UVCryptoOffice.open(bytes);  // throws CryptoError for unsupported or damaged files
 *        const plain = await unlocker.unlock(password, { onProgress });  // throws 'wrong-password' or another CryptoError
 * Loaded as a classic script (window.UVCryptoOffice) and in Node for tests. Needs UVCryptoCore.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cryptoCore.js'));
    else root.UVCryptoOffice = factory(root.UVCryptoCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const { CryptoError, LIMITS } = Core;
    const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    const ENDOFCHAIN = 0xfffffffe;
    const FREESECT = 0xffffffff;
    const SEGMENT = 4096;
    const damaged = () => new CryptoError('damaged', 'The encryption details in this file are damaged.');

    // ------------------------------------------------------------------ compound file reader

    /**
     * Reads the named streams out of a compound file. Every size, sector number and chain length is checked, so a
     * hostile file ends in a CryptoError and never loops or reads outside the buffer.
     * @returns {{ stream: (name: string) => Uint8Array | null }}
     */
    function readCompoundFile(bytes) {
        if (bytes.length < 512 || !OLE_MAGIC.every((b, i) => bytes[i] === b)) throw damaged();
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const sectorShift = view.getUint16(30, true);
        const miniShift = view.getUint16(32, true);
        if ((sectorShift !== 9 && sectorShift !== 12) || miniShift !== 6) throw damaged();
        const sectorSize = 1 << sectorShift;
        const sectorCount = Math.floor((bytes.length - 512) / sectorSize);
        const sectorAt = (n) => {
            if (n >= sectorCount) throw damaged();
            return 512 + n * sectorSize;
        };
        const fatSectors = view.getUint32(44, true);
        const dirStart = view.getUint32(48, true);
        const miniCutoff = view.getUint32(56, true);
        const miniFatStart = view.getUint32(60, true);
        const miniFatCount = view.getUint32(64, true);
        let difatStart = view.getUint32(68, true);
        const difatCount = view.getUint32(72, true);
        if (fatSectors > sectorCount || difatCount > sectorCount || miniFatCount > sectorCount) throw damaged();

        const fatIds = [];
        for (let i = 0; i < 109 && fatIds.length < fatSectors; i++) {
            const id = view.getUint32(76 + i * 4, true);
            if (id !== FREESECT) fatIds.push(id);
        }
        for (let d = 0; d < difatCount && difatStart < ENDOFCHAIN && fatIds.length < fatSectors; d++) {
            const at = sectorAt(difatStart);
            for (let i = 0; i < sectorSize / 4 - 1 && fatIds.length < fatSectors; i++) {
                const id = view.getUint32(at + i * 4, true);
                if (id !== FREESECT) fatIds.push(id);
            }
            difatStart = view.getUint32(at + sectorSize - 4, true);
        }
        const perSector = sectorSize / 4;
        const fat = new Uint32Array(fatIds.length * perSector);
        fatIds.forEach((id, n) => {
            const at = sectorAt(id);
            for (let i = 0; i < perSector; i++) fat[n * perSector + i] = view.getUint32(at + i * 4, true);
        });

        const chain = (start, table) => {
            const ids = [];
            let id = start;
            while (id < ENDOFCHAIN) {
                if (id >= table.length || ids.length > table.length) throw damaged();
                ids.push(id);
                id = table[id];
            }
            return ids;
        };
        const readBig = (start, size) => {
            const ids = chain(start, fat);
            if (ids.length * sectorSize < size) throw damaged();
            const out = new Uint8Array(size);
            for (let i = 0; i < ids.length && i * sectorSize < size; i++) {
                const at = sectorAt(ids[i]);
                out.set(bytes.subarray(at, Math.min(at + sectorSize, at + size - i * sectorSize)), i * sectorSize);
            }
            return out;
        };

        const dirBytes = readBig(dirStart, Math.min(chain(dirStart, fat).length * sectorSize, 16 * 1024 * 1024));
        const entries = [];
        for (let at = 0; at + 128 <= dirBytes.length; at += 128) {
            const dv = new DataView(dirBytes.buffer, dirBytes.byteOffset + at, 128);
            const nameLength = dv.getUint16(64, true);
            const type = dirBytes[at + 66];
            if (type === 0 || nameLength < 2 || nameLength > 64) continue;
            let name = '';
            for (let i = 0; i < nameLength / 2 - 1; i++) name += String.fromCharCode(dv.getUint16(i * 2, true));
            entries.push({ name, type, start: dv.getUint32(116, true), size: sectorSize === 512 ? dv.getUint32(120, true) : Number(dv.getBigUint64(120, true)) });
        }
        const rootEntry = entries.find((e) => e.type === 5) || null;

        let miniFat = null;
        let miniStream = null;
        const small = (entry) => {
            if (!rootEntry) throw damaged();
            if (!miniFat) {
                const raw = readBig(miniFatStart, Math.min(chain(miniFatStart, fat).length * sectorSize, 16 * 1024 * 1024));
                miniFat = new Uint32Array(raw.length / 4);
                const mv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
                for (let i = 0; i < miniFat.length; i++) miniFat[i] = mv.getUint32(i * 4, true);
                miniStream = readBig(rootEntry.start, rootEntry.size);
            }
            const ids = chain(entry.start, miniFat);
            if (ids.length * 64 < entry.size) throw damaged();
            const out = new Uint8Array(entry.size);
            for (let i = 0; i < ids.length && i * 64 < entry.size; i++) {
                const at = ids[i] * 64;
                if (at + 64 > miniStream.length) throw damaged();
                out.set(miniStream.subarray(at, Math.min(at + 64, at + entry.size - i * 64)), i * 64);
            }
            return out;
        };

        return {
            stream(name) {
                const entry = entries.find((e) => e.type === 2 && e.name === name);
                if (!entry) return null;
                if (entry.size > LIMITS.maxInputBytes) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
                return entry.size < miniCutoff ? small(entry) : readBig(entry.start, entry.size);
            },
        };
    }

    // ------------------------------------------------------------------ EncryptionInfo

    /** Pulls attributes of the first element with this local name out of the descriptor XML (no DOM, no entities). */
    function attributesOf(xml, tag) {
        const match = new RegExp('<(?:[A-Za-z0-9]+:)?' + tag + '\\b([^>]*?)/?>').exec(xml);
        if (!match) return null;
        const out = {};
        const re = /([A-Za-z0-9:_-]+)\s*=\s*"([^"]*)"/g;
        let m;
        while ((m = re.exec(match[1]))) out[m[1].replace(/^[A-Za-z0-9]+:/, '')] = m[2];
        return out;
    }

    function intAttr(map, key, max) {
        const value = Number(map && map[key]);
        if (!Number.isInteger(value) || value < 0 || value > max) throw damaged();
        return value;
    }

    function parseAgile(info) {
        const xmlBytes = info.subarray(8);
        if (xmlBytes.length > LIMITS.maxXmlChars) throw damaged();
        const xml = new TextDecoder('utf-8').decode(xmlBytes).replace(/^\uFEFF/, '');
        const keyData = attributesOf(xml, 'keyData');
        const encryptedKey = attributesOf(xml, 'encryptedKey');
        const integrity = attributesOf(xml, 'dataIntegrity');
        if (!keyData || !encryptedKey) throw damaged();
        const unsupported = () => new CryptoError('unsupported', 'This file uses an encryption method that Ultimate Viewer cannot open. Open it with the app that made it.');
        for (const set of [keyData, encryptedKey]) {
            if (set.cipherAlgorithm !== 'AES' || set.cipherChaining !== 'ChainingModeCBC' || !Core.hashName(set.hashAlgorithm)) throw unsupported();
        }
        const spinCount = intAttr(encryptedKey, 'spinCount', 0xffffffff);
        if (spinCount > LIMITS.maxIterations) {
            throw new CryptoError('too-heavy', 'This file asks for more password work than the viewer allows, so it will not be opened. It may be damaged or hostile.');
        }
        const parsed = (set) => ({
            salt: Core.base64ToBytes(set.saltValue),
            keyBits: intAttr(set, 'keyBits', 256),
            blockSize: intAttr(set, 'blockSize', 64),
            hashSize: intAttr(set, 'hashSize', 64),
            saltSize: intAttr(set, 'saltSize', 64),
            hash: Core.hashName(set.hashAlgorithm),
        });
        const data = parsed(keyData);
        const key = parsed(encryptedKey);
        for (const p of [data, key]) {
            if (![128, 192, 256].includes(p.keyBits) || p.blockSize !== 16 || p.hashSize !== Core.HASH_BYTES[p.hash] || p.salt.length !== p.saltSize || p.saltSize < 1) throw damaged();
        }
        if (!integrity) throw damaged();
        return {
            scheme: 'agile',
            data,
            key,
            spinCount,
            encryptedVerifierInput: Core.base64ToBytes(encryptedKey.encryptedVerifierHashInput),
            encryptedVerifierValue: Core.base64ToBytes(encryptedKey.encryptedVerifierHashValue),
            encryptedKeyValue: Core.base64ToBytes(encryptedKey.encryptedKeyValue),
            encryptedHmacKey: Core.base64ToBytes(integrity.encryptedHmacKey),
            encryptedHmacValue: Core.base64ToBytes(integrity.encryptedHmacValue),
        };
    }

    function parseStandard(info) {
        if (info.length < 12 + 32 + 4) throw damaged();
        const view = new DataView(info.buffer, info.byteOffset, info.byteLength);
        const flags = view.getUint32(4, true);
        const headerSize = view.getUint32(8, true);
        if (headerSize < 32 || 12 + headerSize + 4 > info.length) throw damaged();
        const algorithm = view.getUint32(12 + 8, true);
        const hashAlgorithm = view.getUint32(12 + 12, true);
        const keySize = view.getUint32(12 + 16, true);
        if ((flags & 0x20) === 0 || (flags & 0x10) !== 0 || ![0x660e, 0x660f, 0x6610].includes(algorithm) || hashAlgorithm !== 0x8004) {
            throw new CryptoError('unsupported', 'This file uses an encryption method that Ultimate Viewer cannot open. Open it with the app that made it.');
        }
        if (keySize !== { 0x660e: 128, 0x660f: 192, 0x6610: 256 }[algorithm]) throw damaged();
        const at = 12 + headerSize;
        const saltSize = view.getUint32(at, true);
        if (saltSize !== 16 || at + 4 + saltSize + 16 + 4 + 32 > info.length) throw damaged();
        const hashSize = view.getUint32(at + 4 + saltSize + 16, true);
        if (hashSize !== 20) throw damaged();
        const verifierAt = at + 4 + saltSize;
        return {
            scheme: 'standard',
            keyBytes: keySize / 8,
            salt: info.slice(at + 4, at + 4 + saltSize),
            encryptedVerifier: info.slice(verifierAt, verifierAt + 16),
            encryptedVerifierHash: info.slice(verifierAt + 20, verifierAt + 52),
        };
    }

    function parseEncryptionInfo(info) {
        if (info.length < 8) throw damaged();
        const major = info[0] | (info[1] << 8);
        const minor = info[2] | (info[3] << 8);
        if (major === 4 && minor === 4) return parseAgile(info);
        if (minor === 2 && major >= 2 && major <= 4) return parseStandard(info);
        throw new CryptoError('unsupported', 'This file uses an encryption method that Ultimate Viewer cannot open. Open it with the app that made it.');
    }

    // ------------------------------------------------------------------ Agile

    const BLOCK = {
        verifierInput: new Uint8Array([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]),
        verifierValue: new Uint8Array([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]),
        keyValue: new Uint8Array([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]),
        hmacKey: new Uint8Array([0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6]),
        hmacValue: new Uint8Array([0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33]),
    };

    /** Resizes a hash to `size` bytes: cut when longer, pad with 0x36 when shorter. */
    function fit(bytes, size, fill) {
        if (bytes.length >= size) return bytes.slice(0, size);
        const out = new Uint8Array(size).fill(fill);
        out.set(bytes);
        return out;
    }

    /** The slow part: H0 = H(salt + password), then spinCount rounds H = H(counter + H). Awaitable in slices. */
    async function spinHash(params, passwordBytes, onProgress) {
        const hash = params.key.hash;
        let h = await Core.digest(hash, Core.concat(params.key.salt, passwordBytes));
        const total = params.spinCount;
        const step = Math.max(1, Math.floor(total / 50));
        for (let i = 0; i < total; i++) {
            h = await Core.digest(hash, Core.concat(Core.u32le(i), h));
            if (i % step === step - 1) {
                if (onProgress) onProgress(i / total);
                await Core.pause();
            }
        }
        return h;
    }

    async function agileKey(params, h, blockKey) {
        const material = await Core.digest(params.key.hash, Core.concat(h, blockKey));
        return fit(material, params.key.keyBits / 8, 0x36);
    }

    async function agileIv(params, blockKey) {
        const material = await Core.digest(params.data.hash, Core.concat(params.data.salt, blockKey));
        return fit(material, 16, 0x36);
    }

    async function unlockAgile(params, stream, passwordBytes, hooks) {
        const h = await spinHash(params, passwordBytes, hooks.onProgress);
        const keyIv = fit(params.key.salt, 16, 0x36);
        const wrong = () => new CryptoError('wrong-password', 'The password is incorrect. Try again.');
        let verifierInput;
        let verifierValue;
        try {
            verifierInput = await Core.aesCbcDecryptNoPad(await agileKey(params, h, BLOCK.verifierInput), keyIv, params.encryptedVerifierInput);
            verifierValue = await Core.aesCbcDecryptNoPad(await agileKey(params, h, BLOCK.verifierValue), keyIv, params.encryptedVerifierValue);
        } catch (error) {
            if (error instanceof CryptoError) throw damaged();
            throw error;
        }
        const expected = await Core.digest(params.key.hash, verifierInput.subarray(0, params.key.saltSize));
        if (!Core.equalBytes(expected, verifierValue.subarray(0, params.key.hashSize))) throw wrong();

        const keyValue = await Core.aesCbcDecryptNoPad(await agileKey(params, h, BLOCK.keyValue), keyIv, params.encryptedKeyValue);
        const key = keyValue.slice(0, params.data.keyBits / 8);
        Core.wipe(h, keyValue, verifierInput, verifierValue);

        // The integrity check: HMAC over the whole EncryptedPackage stream, with a key that is itself encrypted.
        const hmacKey = await Core.aesCbcDecryptNoPad(key, await agileIv(params, BLOCK.hmacKey), params.encryptedHmacKey);
        const hmacValue = await Core.aesCbcDecryptNoPad(key, await agileIv(params, BLOCK.hmacValue), params.encryptedHmacValue);
        const actual = await Core.hmac(params.data.hash, hmacKey.subarray(0, params.data.hashSize), stream);
        if (!Core.equalBytes(actual, hmacValue.subarray(0, params.data.hashSize))) {
            Core.wipe(key, hmacKey);
            throw new CryptoError('damaged', 'The password is right, but the file has been changed or damaged, so it will not be opened.');
        }
        Core.wipe(hmacKey, hmacValue);

        const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
        const size = Number(view.getBigUint64(0, true));
        if (size > LIMITS.maxPlainBytes) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
        if (size > stream.length - 8) throw damaged();
        const out = new Uint8Array(size);
        const segments = Math.ceil(size / SEGMENT);
        for (let i = 0; i < segments; i++) {
            const from = 8 + i * SEGMENT;
            const want = Math.min(SEGMENT, size - i * SEGMENT);
            const padded = Math.ceil(want / 16) * 16;
            if (from + padded > stream.length) throw damaged();
            const plain = await Core.aesCbcDecryptNoPad(key, await agileIv(params, Core.u32le(i)), stream.subarray(from, from + padded));
            out.set(plain.subarray(0, want), i * SEGMENT);
            if (i % 256 === 255) {
                if (hooks.onProgress) hooks.onProgress(1);
                await Core.pause();
            }
        }
        Core.wipe(key);
        return out;
    }

    // ------------------------------------------------------------------ Standard

    async function unlockStandard(params, stream, passwordBytes, hooks) {
        let h = await Core.digest('SHA-1', Core.concat(params.salt, passwordBytes));
        for (let i = 0; i < 50000; i++) {
            h = await Core.digest('SHA-1', Core.concat(Core.u32le(i), h));
            if (i % 1000 === 999) {
                if (hooks.onProgress) hooks.onProgress(i / 50000);
                await Core.pause();
            }
        }
        const final = await Core.digest('SHA-1', Core.concat(h, Core.u32le(0)));
        const x = async (fill) => {
            const buf = new Uint8Array(64).fill(fill);
            for (let i = 0; i < final.length; i++) buf[i] ^= final[i];
            return Core.digest('SHA-1', buf);
        };
        const key = Core.concat(await x(0x36), await x(0x5c)).slice(0, params.keyBytes);
        const verifier = await Core.aesEcbDecrypt(key, params.encryptedVerifier);
        const verifierHash = await Core.aesEcbDecrypt(key, params.encryptedVerifierHash);
        const expected = await Core.digest('SHA-1', verifier);
        if (!Core.equalBytes(expected, verifierHash.subarray(0, 20))) throw new CryptoError('wrong-password', 'The password is incorrect. Try again.');

        const view = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
        const size = Number(view.getBigUint64(0, true));
        if (size > LIMITS.maxPlainBytes) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
        const padded = Math.ceil(size / 16) * 16;
        if (8 + padded > stream.length) throw damaged();
        const out = new Uint8Array(size);
        const slice = 16 * 1024 * 1024;
        for (let at = 0; at < padded; at += slice) {
            const plain = await Core.aesEcbDecrypt(key, stream.subarray(8 + at, 8 + Math.min(at + slice, padded)));
            out.set(plain.subarray(0, Math.min(plain.length, size - at)), at);
            await Core.pause();
        }
        Core.wipe(key, final);
        return out;
    }

    // ------------------------------------------------------------------ entry point

    /**
     * Reads the descriptor of an encrypted Office file. Throws a CryptoError when the file is damaged or uses a scheme
     * that is not supported, before any password is asked for.
     * @param {Uint8Array} bytes
     */
    function open(bytes) {
        if (bytes.length > LIMITS.maxInputBytes) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
        const cfb = readCompoundFile(bytes);
        const info = cfb.stream('EncryptionInfo');
        const stream = cfb.stream('EncryptedPackage');
        if (!info || !stream || stream.length < 8) throw damaged();
        const params = parseEncryptionInfo(info);
        return {
            scheme: params.scheme,
            /**
             * @param {string} password
             * @param {{ onProgress?: (fraction: number) => void }} [hooks]
             * @returns {Promise<Uint8Array>} the plain zip package
             */
            async unlock(password, hooks) {
                const passwordBytes = Core.utf16le(password);
                try {
                    return params.scheme === 'agile'
                        ? await unlockAgile(params, stream, passwordBytes, hooks || {})
                        : await unlockStandard(params, stream, passwordBytes, hooks || {});
                } finally {
                    Core.wipe(passwordBytes);
                }
            },
        };
    }

    return { open, readCompoundFile, parseEncryptionInfo };
});
