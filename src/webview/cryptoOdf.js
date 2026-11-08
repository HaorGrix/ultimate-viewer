/* Opens password-protected OpenDocument files (odt, ods, odp and the other ODF types).
 *
 * An encrypted ODF file is still a zip. META-INF/manifest.xml lists every part, and each encrypted part carries an
 * encryption-data element: the key is PBKDF2-HMAC-SHA-1 over a start key (a hash of the password), the part is
 * deflated, padded and encrypted with AES-CBC, and a checksum of its first 1024 decrypted bytes proves the password.
 * The result here is a new plain zip with every part decrypted and inflated and the encryption elements removed.
 *
 * Supported: AES-128/192/256-CBC with PBKDF2 (ODF 1.2 and later, what LibreOffice and Apache OpenOffice write when
 * saving as ODF 1.2). Not supported, and reported as such: the Blowfish CFB variant of ODF 1.0/1.1 (it needs a
 * Blowfish implementation that WebCrypto does not have) and the AES-256-GCM with Argon2id variant that the newest
 * LibreOffice writes for ODF 1.4 (it needs Argon2).
 *
 * Usage: const unlocker = await UVCryptoOdf.open(JSZip, bytes);
 *        const plain = await unlocker.unlock(password, { onProgress });
 * Loaded as a classic script (window.UVCryptoOdf) and in Node for tests. Needs UVCryptoCore.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./cryptoCore.js'));
    else root.UVCryptoOdf = factory(root.UVCryptoCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
    'use strict';

    const { CryptoError, LIMITS } = Core;
    const damaged = () => new CryptoError('damaged', 'The encryption details in this file are damaged.');
    const unsupported = (text) => new CryptoError('unsupported', text);

    function decodeXml(text) {
        return String(text).replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (all, name) => {
            const known = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[name.toLowerCase()];
            if (known) return known;
            const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
            return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
        });
    }

    function attributes(text) {
        const out = {};
        const re = /([A-Za-z0-9:_-]+)\s*=\s*"([^"]*)"/g;
        let m;
        while ((m = re.exec(text))) out[m[1]] = decodeXml(m[2]);
        return out;
    }

    /** The attribute with this local name (ignoring the namespace prefix), or undefined. */
    function pick(map, local) {
        if (!map) return undefined;
        for (const key of Object.keys(map)) if (key.replace(/^[A-Za-z0-9]+:/, '') === local) return map[key];
        return undefined;
    }

    function hashFromName(name, fallback) {
        const n = String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (n.includes('sha512')) return 'SHA-512';
        if (n.includes('sha384')) return 'SHA-384';
        if (n.includes('sha256')) return 'SHA-256';
        if (n.includes('sha1')) return 'SHA-1';
        return fallback;
    }

    function wholeNumber(text, max) {
        const n = Number(text);
        if (!Number.isInteger(n) || n < 0 || n > max) throw damaged();
        return n;
    }

    /** Reads the manifest into one record per encrypted part. Throws for unsupported methods. */
    function parseManifest(xml) {
        const entries = [];
        const re = /<manifest:file-entry\b([^>]*?)(?:\/>|>([\s\S]*?)<\/manifest:file-entry>)/g;
        let m;
        while ((m = re.exec(xml))) {
            const body = m[2] || '';
            const data = /<manifest:encryption-data\b([^>]*)>([\s\S]*?)<\/manifest:encryption-data>/.exec(body);
            if (!data) continue;
            const file = attributes(m[1]);
            const path = pick(file, 'full-path');
            if (!path) throw damaged();
            const inner = data[2];
            const find = (tag) => {
                const t = new RegExp('<manifest:' + tag + '\\b([^>]*?)/?>').exec(inner);
                return t ? attributes(t[1]) : null;
            };
            const algorithm = find('algorithm');
            const derivation = find('key-derivation');
            const start = find('start-key-generation');
            const algorithmName = String(pick(algorithm, 'algorithm-name') || '');
            const derivationName = String(pick(derivation, 'key-derivation-name') || '');
            if (/gcm/i.test(algorithmName) || /argon/i.test(derivationName)) {
                throw unsupported('This OpenDocument file uses the newer ODF 1.4 encryption (Argon2) that Ultimate Viewer cannot open yet. Open it with LibreOffice, or save it as ODF 1.2 with a password.');
            }
            if (/blowfish/i.test(algorithmName)) {
                throw unsupported('This OpenDocument file uses the old Blowfish encryption of ODF 1.0 and 1.1 that Ultimate Viewer cannot open. Open it with LibreOffice, or save it again as ODF 1.2 with a password.');
            }
            const aes = /aes(128|192|256)-cbc/i.exec(algorithmName);
            if (!aes || !/^pbkdf2$/i.test(derivationName)) throw unsupported('This OpenDocument file uses an encryption method that Ultimate Viewer cannot open. Open it with LibreOffice or another app.');
            const keyBytes = Number(aes[1]) / 8;
            const declared = pick(derivation, 'key-size');
            if (declared !== undefined && Number(declared) !== keyBytes) throw damaged();
            const dataAttributes = attributes(data[1]);
            const checksumType = pick(dataAttributes, 'checksum-type');
            const checksum = pick(dataAttributes, 'checksum');
            entries.push({
                path: path.replace(/^\.?\//, ''),
                size: wholeNumber(pick(file, 'size'), LIMITS.maxPlainBytes + 1),
                iv: Core.base64ToBytes(pick(algorithm, 'initialisation-vector')),
                salt: Core.base64ToBytes(pick(derivation, 'salt')),
                iterations: wholeNumber(pick(derivation, 'iteration-count'), 0xffffffff),
                keyBytes,
                startHash: hashFromName(pick(start, 'start-key-generation-name'), 'SHA-1'),
                checksumHash: checksum && /1k/i.test(String(checksumType)) ? hashFromName(checksumType, null) : null,
                checksum: checksum ? Core.base64ToBytes(checksum) : null,
            });
        }
        for (const e of entries) {
            if (e.iterations > LIMITS.maxIterations) {
                throw new CryptoError('too-heavy', 'This file asks for more password work than the viewer allows, so it will not be opened. It may be damaged or hostile.');
            }
            if (e.iv.length !== 16 || e.salt.length === 0 || e.salt.length > 1024 || e.iterations < 1) throw damaged();
        }
        return entries;
    }

    /** Removes the encryption elements so the rewritten manifest describes plain parts. */
    function plainManifest(xml) {
        return xml.replace(/<manifest:encryption-data\b[\s\S]*?<\/manifest:encryption-data>/g, '');
    }

    async function decryptPart(JSZip, entry, raw, startKey, expectChecksum) {
        const key = await Core.pbkdf2('SHA-1', startKey, entry.salt, entry.iterations, entry.keyBytes);
        if (raw.length === 0 || raw.length % 16 !== 0) throw damaged();
        const decrypted = await Core.aesCbcDecryptNoPad(key, entry.iv, raw);
        Core.wipe(key);
        if (entry.checksum && entry.checksumHash && expectChecksum) {
            const actual = await Core.digest(entry.checksumHash, decrypted.subarray(0, Math.min(1024, decrypted.length)));
            if (!Core.equalBytes(actual, entry.checksum)) throw new CryptoError('wrong-password', 'The password is incorrect. Try again.');
        }
        // The last byte says how many padding bytes follow the deflated data.
        const pad = decrypted[decrypted.length - 1];
        const body = pad >= 1 && pad <= 16 ? decrypted.subarray(0, decrypted.length - pad) : decrypted;
        try {
            return await Core.inflateRaw(body, entry.size, LIMITS.maxPlainBytes, JSZip);
        } catch (error) {
            if (error instanceof CryptoError && error.code === 'damaged' && !entry.checksum) throw new CryptoError('wrong-password', 'The password is incorrect. Try again.');
            throw error;
        }
    }

    /**
     * Reads the manifest of an OpenDocument file. Throws a CryptoError for an unsupported method or damaged details
     * before any password is asked for.
     * @param {object} JSZip the JSZip class
     * @param {Uint8Array} bytes
     */
    async function open(JSZip, bytes) {
        if (bytes.length > LIMITS.maxInputBytes) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
        let zip;
        try {
            zip = await JSZip.loadAsync(bytes);
        } catch {
            throw damaged();
        }
        const names = Object.keys(zip.files);
        if (names.length > LIMITS.maxEntries) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
        const manifestFile = zip.file('META-INF/manifest.xml');
        if (!manifestFile) throw damaged();
        const declared = manifestFile._data && typeof manifestFile._data.uncompressedSize === 'number' ? manifestFile._data.uncompressedSize : 0;
        if (declared > LIMITS.maxXmlChars) throw damaged();
        const manifestXml = await manifestFile.async('string');
        if (manifestXml.length > LIMITS.maxXmlChars) throw damaged();
        const entries = parseManifest(manifestXml);
        if (entries.length === 0) throw damaged();
        for (const e of entries) if (!zip.file(e.path)) throw damaged();
        const encrypted = new Set(entries.map((e) => e.path));

        return {
            /**
             * @param {string} password
             * @param {{ onProgress?: (fraction: number) => void }} [hooks]
             * @returns {Promise<Uint8Array>} a plain OpenDocument zip
             */
            async unlock(password, hooks) {
                const onProgress = hooks && hooks.onProgress;
                const passwordBytes = Core.utf8(password);
                const startKeys = new Map();
                const plain = new JSZip();
                let total = 0;
                try {
                    const startKey = async (hash) => {
                        if (!startKeys.has(hash)) startKeys.set(hash, await Core.digest(hash, passwordBytes));
                        return startKeys.get(hash);
                    };
                    const parts = new Map();
                    for (let i = 0; i < entries.length; i++) {
                        const e = entries[i];
                        const raw = await zip.file(e.path).async('uint8array');
                        parts.set(e.path, await decryptPart(JSZip, e, raw, await startKey(e.startHash), true));
                        total += e.size;
                        if (total > LIMITS.maxPlainBytes) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
                        if (onProgress) onProgress((i + 1) / entries.length);
                        await Core.pause();
                    }
                    const first = zip.file('mimetype');
                    if (first) plain.file('mimetype', await first.async('uint8array'), { compression: 'STORE' });
                    for (const name of names) {
                        const file = zip.files[name];
                        if (name === 'mimetype') continue;
                        if (file.dir) { plain.folder(name.replace(/\/$/, '')); continue; }
                        if (name === 'META-INF/manifest.xml') plain.file(name, plainManifest(manifestXml));
                        else if (encrypted.has(name)) plain.file(name, parts.get(name));
                        else plain.file(name, await file.async('uint8array'));
                    }
                    return await plain.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 1 } });
                } finally {
                    Core.wipe(passwordBytes);
                    for (const k of startKeys.values()) Core.wipe(k);
                }
            },
        };
    }

    return { open, parseManifest, plainManifest };
});
