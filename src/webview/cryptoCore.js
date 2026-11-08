/* Shared building blocks for opening password-protected files: hashing and AES through WebCrypto, AES without padding
 * (Office and OpenDocument do not use PKCS#7), AES-ECB, an own AES block encryptor for the WinZip counter mode, capped
 * inflate and the error type the password modules throw. No DOM. Loaded as a classic script (window.UVCryptoCore) and in
 * Node for tests.
 *
 * Passwords are never stored. Callers turn the typed text into bytes, use them once and wipe them with wipe().
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVCryptoCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MIB = 1024 * 1024;

    /** Work budgets. A hostile file that asks for more ends in a plain message instead of a hang. */
    const LIMITS = Object.freeze({
        /** Office spinCount and PBKDF2 iteration counts above this are refused (the Office default is 100,000). */
        maxIterations: 1000000,
        /** A decrypted document (the same cap the extension uses for editable documents). */
        maxPlainBytes: 200 * MIB,
        /** The encrypted file that is read into memory. */
        maxInputBytes: 200 * MIB,
        /** Entries in an encrypted zip or OpenDocument package. */
        maxEntries: 5000,
        /** Sum of the sizes an encrypted zip declares (the same cap as the archive viewer). */
        maxTotalBytes: 1024 * MIB,
        /** Text parts read from an OpenDocument package (manifest, descriptor XML). */
        maxXmlChars: 1024 * 1024,
    });

    class CryptoError extends Error {
        /**
         * @param {'wrong-password'|'unsupported'|'too-heavy'|'too-large'|'damaged'|'cancelled'} code
         * @param {string} message plain English, passed through UVI18n.t by the caller
         */
        constructor(code, message) {
            super(message);
            this.name = 'CryptoError';
            this.code = code;
        }
    }

    function subtle() {
        const c = typeof self !== 'undefined' && self.crypto ? self.crypto : globalThis.crypto;
        if (!c || !c.subtle) throw new CryptoError('unsupported', 'This editor does not offer the cryptography needed to open a password-protected file.');
        return c.subtle;
    }

    function concat(...parts) {
        let total = 0;
        for (const p of parts) total += p.length;
        const out = new Uint8Array(total);
        let at = 0;
        for (const p of parts) { out.set(p, at); at += p.length; }
        return out;
    }

    /** Overwrites a typed array. Best effort: the engine may have copied it, but nothing of ours keeps a reference. */
    function wipe(...arrays) {
        for (const a of arrays) if (a && typeof a.fill === 'function') a.fill(0);
    }

    function equalBytes(a, b) {
        if (a.length !== b.length) return false;
        let diff = 0;
        for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
        return diff === 0;
    }

    const textEncoder = new TextEncoder();
    const utf8 = (text) => textEncoder.encode(text);

    /** UTF-16LE bytes of a string, the way Office hashes a password. */
    function utf16le(text) {
        const out = new Uint8Array(text.length * 2);
        for (let i = 0; i < text.length; i++) {
            const c = text.charCodeAt(i);
            out[i * 2] = c & 0xff;
            out[i * 2 + 1] = c >> 8;
        }
        return out;
    }

    function base64ToBytes(text) {
        let binary;
        try {
            binary = atob(String(text).replace(/\s+/g, ''));
        } catch {
            throw new CryptoError('damaged', 'The encryption details in this file are damaged.');
        }
        const out = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
        return out;
    }

    function u32le(n) {
        return new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
    }

    /** Gives the page a turn to paint and handle input. */
    function pause() {
        return new Promise((resolve) => setTimeout(resolve, 0));
    }

    const HASHES = { SHA1: 'SHA-1', 'SHA-1': 'SHA-1', SHA256: 'SHA-256', 'SHA-256': 'SHA-256', SHA384: 'SHA-384', 'SHA-384': 'SHA-384', SHA512: 'SHA-512', 'SHA-512': 'SHA-512' };
    const HASH_BYTES = { 'SHA-1': 20, 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64 };

    /** Maps a name from a file (SHA512, SHA-1, sha256) to the WebCrypto name, or null when it is not one WebCrypto has. */
    function hashName(name) {
        return HASHES[String(name || '').toUpperCase()] || null;
    }

    async function digest(algorithm, data) {
        return new Uint8Array(await subtle().digest(algorithm, data));
    }

    async function hmac(algorithm, keyBytes, data) {
        const key = await subtle().importKey('raw', keyBytes, { name: 'HMAC', hash: algorithm }, false, ['sign']);
        return new Uint8Array(await subtle().sign('HMAC', key, data));
    }

    /** PBKDF2 with HMAC-SHA-1 (or another hash), returning `length` bytes. */
    async function pbkdf2(hash, passwordBytes, salt, iterations, length) {
        const key = await subtle().importKey('raw', passwordBytes, 'PBKDF2', false, ['deriveBits']);
        return new Uint8Array(await subtle().deriveBits({ name: 'PBKDF2', hash, salt, iterations }, key, length * 8));
    }

    async function aesKey(keyBytes, usages) {
        if (![16, 24, 32].includes(keyBytes.length)) throw new CryptoError('damaged', 'The encryption details in this file are damaged.');
        return subtle().importKey('raw', keyBytes, 'AES-CBC', false, usages);
    }

    /**
     * AES-CBC decryption without padding. SubtleCrypto always removes PKCS#7 padding, so one extra block is appended
     * that decrypts to a full block of valid padding: it is the encryption of 16 x 0x10 chained from the last cipher
     * block, which is what encrypting an empty message with that block as the IV produces.
     */
    async function aesCbcDecryptNoPad(keyBytes, iv, data) {
        if (data.length % 16 !== 0 || iv.length !== 16) throw new CryptoError('damaged', 'The encrypted data in this file is damaged.');
        if (data.length === 0) return new Uint8Array(0);
        const key = await aesKey(keyBytes, ['encrypt', 'decrypt']);
        const last = data.subarray(data.length - 16);
        const pad = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv: last }, key, new Uint8Array(0)));
        return new Uint8Array(await subtle().decrypt({ name: 'AES-CBC', iv }, key, concat(data, pad.subarray(0, 16))));
    }

    /** AES-CBC encryption without padding (the inverse of the above; used by tests and fixtures). */
    async function aesCbcEncryptNoPad(keyBytes, iv, data) {
        if (data.length % 16 !== 0 || iv.length !== 16) throw new CryptoError('damaged', 'The data to encrypt must be whole blocks.');
        const key = await aesKey(keyBytes, ['encrypt', 'decrypt']);
        const out = new Uint8Array(await subtle().encrypt({ name: 'AES-CBC', iv }, key, data));
        return out.subarray(0, data.length);
    }

    /**
     * AES-ECB decryption. CBC with a zero IV gives D(c[i]) xor c[i-1] per block, so XOR-ing each block with the
     * previous cipher block (the IV for the first) leaves D(c[i]).
     */
    async function aesEcbDecrypt(keyBytes, data) {
        if (data.length % 16 !== 0) throw new CryptoError('damaged', 'The encrypted data in this file is damaged.');
        const zero = new Uint8Array(16);
        const chained = await aesCbcDecryptNoPad(keyBytes, zero, data);
        for (let i = data.length - 1; i >= 16; i--) chained[i] ^= data[i - 16];
        return chained;
    }

    // ------------------------------------------------------------------ AES block encryption (WinZip counter mode)

    let tables = null;

    function aesTables() {
        if (tables) return tables;
        const sbox = new Uint8Array(256);
        let p = 1;
        let q = 1;
        do {
            p = (p ^ (p << 1) ^ (p & 0x80 ? 0x1b : 0)) & 0xff;
            q ^= (q << 1) & 0xff;
            q ^= (q << 2) & 0xff;
            q ^= (q << 4) & 0xff;
            if (q & 0x80) q ^= 0x09;
            const rot = (x, n) => ((x << n) | (x >> (8 - n))) & 0xff;
            sbox[p] = q ^ rot(q, 1) ^ rot(q, 2) ^ rot(q, 3) ^ rot(q, 4) ^ 0x63;
        } while (p !== 1);
        sbox[0] = 0x63;
        const te0 = new Uint32Array(256);
        const te1 = new Uint32Array(256);
        const te2 = new Uint32Array(256);
        const te3 = new Uint32Array(256);
        for (let i = 0; i < 256; i++) {
            const s = sbox[i];
            const s2 = ((s << 1) ^ (s & 0x80 ? 0x1b : 0)) & 0xff;
            const s3 = s2 ^ s;
            te0[i] = ((s2 << 24) | (s << 16) | (s << 8) | s3) >>> 0;
            te1[i] = ((te0[i] >>> 8) | (te0[i] << 24)) >>> 0;
            te2[i] = ((te0[i] >>> 16) | (te0[i] << 16)) >>> 0;
            te3[i] = ((te0[i] >>> 24) | (te0[i] << 8)) >>> 0;
        }
        tables = { sbox, te0, te1, te2, te3 };
        return tables;
    }

    /** AES encryption of single blocks (128, 192 or 256 bit keys). */
    function createAesEncryptor(keyBytes) {
        if (![16, 24, 32].includes(keyBytes.length)) throw new CryptoError('damaged', 'The encryption details in this file are damaged.');
        const { sbox, te0, te1, te2, te3 } = aesTables();
        const nk = keyBytes.length / 4;
        const rounds = nk + 6;
        const rk = new Uint32Array(4 * (rounds + 1));
        for (let i = 0; i < nk; i++) rk[i] = ((keyBytes[4 * i] << 24) | (keyBytes[4 * i + 1] << 16) | (keyBytes[4 * i + 2] << 8) | keyBytes[4 * i + 3]) >>> 0;
        const sub = (w) => ((sbox[w >>> 24] << 24) | (sbox[(w >>> 16) & 255] << 16) | (sbox[(w >>> 8) & 255] << 8) | sbox[w & 255]) >>> 0;
        let rcon = 1;
        for (let i = nk; i < rk.length; i++) {
            let t = rk[i - 1];
            if (i % nk === 0) {
                t = sub(((t << 8) | (t >>> 24)) >>> 0) ^ (rcon << 24);
                rcon = ((rcon << 1) ^ (rcon & 0x80 ? 0x1b : 0)) & 0xff;
            } else if (nk > 6 && i % nk === 4) {
                t = sub(t);
            }
            rk[i] = (rk[i - nk] ^ t) >>> 0;
        }
        /** Encrypts the block given as four big-endian words and writes four words to `out`. */
        function encryptWords(a, b, c, d, out) {
            let s0 = (a ^ rk[0]) >>> 0;
            let s1 = (b ^ rk[1]) >>> 0;
            let s2 = (c ^ rk[2]) >>> 0;
            let s3 = (d ^ rk[3]) >>> 0;
            let k = 4;
            for (let r = 1; r < rounds; r++, k += 4) {
                const t0 = te0[s0 >>> 24] ^ te1[(s1 >>> 16) & 255] ^ te2[(s2 >>> 8) & 255] ^ te3[s3 & 255] ^ rk[k];
                const t1 = te0[s1 >>> 24] ^ te1[(s2 >>> 16) & 255] ^ te2[(s3 >>> 8) & 255] ^ te3[s0 & 255] ^ rk[k + 1];
                const t2 = te0[s2 >>> 24] ^ te1[(s3 >>> 16) & 255] ^ te2[(s0 >>> 8) & 255] ^ te3[s1 & 255] ^ rk[k + 2];
                const t3 = te0[s3 >>> 24] ^ te1[(s0 >>> 16) & 255] ^ te2[(s1 >>> 8) & 255] ^ te3[s2 & 255] ^ rk[k + 3];
                s0 = t0 >>> 0; s1 = t1 >>> 0; s2 = t2 >>> 0; s3 = t3 >>> 0;
            }
            out[0] = ((sbox[s0 >>> 24] << 24) | (sbox[(s1 >>> 16) & 255] << 16) | (sbox[(s2 >>> 8) & 255] << 8) | sbox[s3 & 255]) ^ rk[k];
            out[1] = ((sbox[s1 >>> 24] << 24) | (sbox[(s2 >>> 16) & 255] << 16) | (sbox[(s3 >>> 8) & 255] << 8) | sbox[s0 & 255]) ^ rk[k + 1];
            out[2] = ((sbox[s2 >>> 24] << 24) | (sbox[(s3 >>> 16) & 255] << 16) | (sbox[(s0 >>> 8) & 255] << 8) | sbox[s1 & 255]) ^ rk[k + 2];
            out[3] = ((sbox[s3 >>> 24] << 24) | (sbox[(s0 >>> 16) & 255] << 16) | (sbox[(s1 >>> 8) & 255] << 8) | sbox[s2 & 255]) ^ rk[k + 3];
        }
        return {
            /** @param {Uint8Array} block 16 bytes */
            encryptBlock(block) {
                const w = (i) => ((block[i] << 24) | (block[i + 1] << 16) | (block[i + 2] << 8) | block[i + 3]) >>> 0;
                const out = new Int32Array(4);
                encryptWords(w(0), w(4), w(8), w(12), out);
                const bytes = new Uint8Array(16);
                for (let i = 0; i < 4; i++) {
                    bytes[4 * i] = out[i] >>> 24; bytes[4 * i + 1] = (out[i] >>> 16) & 255; bytes[4 * i + 2] = (out[i] >>> 8) & 255; bytes[4 * i + 3] = out[i] & 255;
                }
                return bytes;
            },
            /**
             * XORs `data` in place with the WinZip keystream: the 16-byte block holding a little-endian counter that
             * starts at 1 and is encrypted for every 16 bytes. Handles up to 2^32 blocks.
             */
            applyWinZipCounter(data, startBlock) {
                const out = new Int32Array(4);
                let counter = (startBlock || 0) + 1;
                for (let at = 0; at < data.length; at += 16, counter++) {
                    const c = counter >>> 0;
                    const w0 = (((c & 0xff) << 24) | (((c >>> 8) & 0xff) << 16) | (((c >>> 16) & 0xff) << 8) | (c >>> 24)) >>> 0;
                    encryptWords(w0, 0, 0, 0, out);
                    const n = Math.min(16, data.length - at);
                    for (let i = 0; i < n; i++) data[at + i] ^= (out[i >> 2] >>> (24 - 8 * (i & 3))) & 255;
                }
            },
        };
    }

    // ------------------------------------------------------------------ inflate

    /**
     * Inflates a raw deflate stream and refuses output above `cap` bytes. Uses the browser's DecompressionStream
     * (Chromium 103 and later) and falls back to JSZip, which reads a one-entry zip built around the stream; the
     * fallback trusts the declared size, which the caller has already checked against the cap.
     * @param {Uint8Array} data raw deflate bytes (trailing bytes after the end of the stream are ignored)
     * @param {number} expectedSize the size the file declares, checked against what comes out
     * @param {number} cap
     * @param {object} [JSZip] needed only for the fallback
     */
    async function inflateRaw(data, expectedSize, cap, JSZip) {
        if (!(expectedSize >= 0) || expectedSize > cap) throw new CryptoError('too-large', 'This file is too large to open with a password here.');
        const Decompress = typeof self !== 'undefined' && self.DecompressionStream ? self.DecompressionStream : globalThis.DecompressionStream;
        if (Decompress) {
            try {
                const reader = new Blob([data]).stream().pipeThrough(new Decompress('deflate-raw')).getReader();
                const out = new Uint8Array(expectedSize);
                let at = 0;
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (at + value.length > expectedSize) { await reader.cancel(); throw new CryptoError('damaged', 'The data in this file is damaged or does not match its description.'); }
                    out.set(value, at);
                    at += value.length;
                }
                if (at !== expectedSize) throw new CryptoError('damaged', 'The data in this file is damaged or does not match its description.');
                return out;
            } catch (error) {
                if (error instanceof CryptoError) throw error;
                // A stream that ends early or carries trailing bytes is retried with the tolerant reader below.
            }
        }
        if (!JSZip) throw new CryptoError('unsupported', 'This editor cannot unpack the data in this file.');
        const name = new Uint8Array([120]);
        const header = new Uint8Array(30 + 1);
        const hv = new DataView(header.buffer);
        hv.setUint32(0, 0x04034b50, true); hv.setUint16(4, 20, true); hv.setUint16(8, 8, true);
        hv.setUint32(18, data.length, true); hv.setUint32(22, expectedSize, true); hv.setUint16(26, 1, true);
        header.set(name, 30);
        const central = new Uint8Array(46 + 1);
        const cv = new DataView(central.buffer);
        cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(10, 8, true);
        cv.setUint32(20, data.length, true); cv.setUint32(24, expectedSize, true); cv.setUint16(28, 1, true); cv.setUint32(42, 0, true);
        central.set(name, 46);
        const end = new Uint8Array(22);
        const ev = new DataView(end.buffer);
        ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, 1, true); ev.setUint16(10, 1, true);
        ev.setUint32(12, central.length, true); ev.setUint32(16, header.length + data.length, true);
        try {
            const zip = await JSZip.loadAsync(concat(header, data, central, end), { checkCRC32: false });
            return await zip.file('x').async('uint8array');
        } catch {
            throw new CryptoError('damaged', 'The data in this file is damaged or does not match its description.');
        }
    }

    return {
        LIMITS, CryptoError, concat, wipe, equalBytes, utf8, utf16le, base64ToBytes, u32le, pause, hashName, HASH_BYTES,
        digest, hmac, pbkdf2, aesCbcDecryptNoPad, aesCbcEncryptNoPad, aesEcbDecrypt, createAesEncryptor, inflateRaw,
    };
});
