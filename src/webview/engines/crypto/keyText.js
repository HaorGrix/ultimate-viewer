/* Readers for three small text formats: age files and key files, OpenSSH public keys, and JSON Web Tokens (JWT).
 * age: the header only (version, recipient stanzas, scrypt work factor); the payload is never read. An age secret key line
 * is reported as present and never copied. JWT: header and claims are decoded for reading; the signature is not verified.
 * Loaded as a classic script (window.UVKeysText) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./pem.js'));
    else root.UVKeysText = factory(root.UVKeysPem);
})(typeof self !== 'undefined' ? self : this, function (Pem) {
    'use strict';

    const MAX_STANZAS = 100;

    // ---- age ----------------------------------------------------------------

    const STANZA_NOTES = {
        X25519: 'Encrypted to an age X25519 recipient (the recipient public key is not stored in the file; the argument is the sender\'s one-time key share).',
        scrypt: 'Encrypted with a passphrase (scrypt).',
        'ssh-ed25519': 'Encrypted to an SSH Ed25519 key (the argument starts with a hash tag of the recipient key).',
        'ssh-rsa': 'Encrypted to an SSH RSA key (the argument is a hash tag of the recipient key).',
        'piv-p256': 'Encrypted to a hardware token (age-plugin-yubikey style).',
    };

    /** Reads an age header from bytes (binary form) or from armour. Returns { version, stanzas, macPresent, payloadBytes }. Throws Error. */
    function ageHeader(bytes) {
        let data = bytes;
        if (data.length > 22 && data[0] === 0x2d) {
            const parsed = Pem.parse(Pem.bytesToText(data));
            const block = parsed.blocks.find((b) => b.label === 'AGE ENCRYPTED FILE');
            if (!block || block.error) throw new Error('The armoured age block is damaged.');
            data = block.bytes;
        }
        const limit = Math.min(data.length, 64 * 1024);
        const head = Pem.bytesToText(data.subarray(0, limit));
        const lines = head.split('\n');
        if (lines[0] !== 'age-encryption.org/v1') throw new Error('This is not an age file.');
        const stanzas = [];
        let offset = lines[0].length + 1;
        let macPresent = false;
        for (let i = 1; i < lines.length; i++) {
            const line = lines[i];
            offset += line.length + 1;
            if (line.startsWith('--- ')) { macPresent = true; break; }
            if (line.startsWith('-> ')) {
                if (stanzas.length >= MAX_STANZAS) throw new Error('The header lists too many recipients.');
                const parts = line.slice(3).split(' ');
                stanzas.push({ type: parts[0].slice(0, 60), args: parts.slice(1).map((a) => a.slice(0, 80)), note: STANZA_NOTES[parts[0]] || 'A recipient type this viewer does not know (it may be a plugin).' });
            }
        }
        if (!macPresent) throw new Error('The age header is cut short or damaged.');
        return { version: 'age-encryption.org/v1', stanzas, macPresent, payloadBytes: Math.max(0, data.length - offset) };
    }

    /** An age key file or recipient list: public keys are listed, secret keys are only counted. */
    function ageKeyFile(text) {
        const publicKeys = [];
        let secretKeys = 0;
        let created = '';
        for (const line of text.split(/\r\n|\n|\r/).slice(0, 2000)) {
            const t = line.trim();
            if (/^AGE-SECRET-KEY-1[A-Z0-9]+$/.test(t)) secretKeys++;
            else if (/^age1[a-z0-9]{50,}$/.test(t)) publicKeys.push(t);
            else if (/^# public key: (age1[a-z0-9]+)$/.test(t)) publicKeys.push(t.slice(14));
            else if (/^# created: /.test(t)) created = t.slice(11, 60);
        }
        return { publicKeys: Array.from(new Set(publicKeys)).slice(0, 200), secretKeys, created };
    }

    // ---- OpenSSH public keys ------------------------------------------------

    /** Reads "ssh-ed25519 AAAA... comment" lines. Returns [{ type, bits, comment, fingerprintInput }]. */
    function sshPublicKeys(text) {
        const out = [];
        for (const line of text.split(/\r\n|\n|\r/).slice(0, 2000)) {
            const m = /^\s*(?:[^\s]+\s+)?((?:ssh-|ecdsa-sha2-|sk-)[A-Za-z0-9@.-]+)\s+([A-Za-z0-9+/=]+)(?:\s+(.*))?$/.exec(line);
            if (!m) continue;
            const blob = Pem.base64Decode(m[2]);
            if (!blob || blob.length < 8) continue;
            const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
            let pos = 0;
            const read = () => {
                if (pos + 4 > blob.length) return null;
                const n = view.getUint32(pos);
                if (n > blob.length - pos - 4) return null;
                const part = blob.subarray(pos + 4, pos + 4 + n);
                pos += 4 + n;
                return part;
            };
            const typeBytes = read();
            if (!typeBytes) continue;
            const type = Pem.bytesToText(typeBytes);
            let bits = 0;
            if (type === 'ssh-rsa') {
                read();
                const n = read();
                if (n) {
                    let i = 0;
                    while (i < n.length && n[i] === 0) i++;
                    bits = n.length > i ? (n.length - i) * 8 - (Math.clz32(n[i]) - 24) : 0;
                }
            } else if (type === 'ssh-ed25519' || type === 'sk-ssh-ed25519@openssh.com') bits = 256;
            else if (type === 'ecdsa-sha2-nistp256' || type === 'sk-ecdsa-sha2-nistp256@openssh.com') bits = 256;
            else if (type === 'ecdsa-sha2-nistp384') bits = 384;
            else if (type === 'ecdsa-sha2-nistp521') bits = 521;
            // eslint-disable-next-line no-control-regex
            out.push({ type, bits, comment: (m[3] || '').replace(/[\u0000-\u001f\u007f-\u009f]/g, '�').slice(0, 200), blob });
        }
        return out;
    }

    /** The key type and whether it is encrypted, from an OpenSSH private key (never any key material). */
    function opensshPrivateKey(bytes) {
        const magic = 'openssh-key-v1\0';
        if (bytes.length < 40 || Pem.bytesToText(bytes.subarray(0, magic.length)) !== magic) throw new Error('This is not an OpenSSH private key.');
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        let pos = magic.length;
        const read = () => {
            if (pos + 4 > bytes.length) throw new Error('The private key is cut short.');
            const n = view.getUint32(pos);
            if (n > bytes.length - pos - 4) throw new Error('The private key is cut short.');
            const part = bytes.subarray(pos + 4, pos + 4 + n);
            pos += 4 + n;
            return part;
        };
        const cipher = Pem.bytesToText(read());
        const kdf = Pem.bytesToText(read());
        read();
        if (pos + 4 > bytes.length) throw new Error('The private key is cut short.');
        pos += 4;
        const pub = read();
        const inner = new DataView(pub.buffer, pub.byteOffset, pub.byteLength);
        const typeLength = pub.length >= 4 ? inner.getUint32(0) : 0;
        const type = typeLength > 0 && typeLength <= pub.length - 4 ? Pem.bytesToText(pub.subarray(4, 4 + typeLength)) : 'unknown';
        let bits = 0;
        if (type === 'ssh-ed25519') bits = 256;
        else if (type === 'ssh-rsa') {
            let p = 4 + typeLength;
            const skip = () => { if (p + 4 > pub.length) return null; const n = inner.getUint32(p); if (n > pub.length - p - 4) return null; const part = pub.subarray(p + 4, p + 4 + n); p += 4 + n; return part; };
            skip();
            const n = skip();
            if (n) {
                let i = 0;
                while (i < n.length && n[i] === 0) i++;
                bits = n.length > i ? (n.length - i) * 8 - (Math.clz32(n[i]) - 24) : 0;
            }
        } else if (type === 'ecdsa-sha2-nistp256') bits = 256;
        else if (type === 'ecdsa-sha2-nistp384') bits = 384;
        else if (type === 'ecdsa-sha2-nistp521') bits = 521;
        return { type, bits, encrypted: cipher !== 'none', cipher, kdf, publicBlob: pub };
    }

    // ---- JWT ----------------------------------------------------------------

    const MAX_JWT = 64 * 1024;

    /** True for "header.payload.signature" (or the unsigned two-dot form) made only of base64url text. */
    function looksLikeJwt(text) {
        const t = text.trim().replace(/^Bearer\s+/i, '');
        return t.length > 20 && t.length <= MAX_JWT && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/.test(t);
    }

    function jsonPart(part, name) {
        const bytes = Pem.base64Decode(part);
        if (!bytes) throw new Error('The ' + name + ' is not valid base64url.');
        let value;
        try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw new Error('The ' + name + ' is not valid JSON.'); }
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The ' + name + ' is not a JSON object.');
        return value;
    }

    /** Decodes a JWT for reading. Returns { header, claims, signatureBytes, warnings }. The signature is not verified. */
    function jwt(text) {
        if (!looksLikeJwt(text)) throw new Error('This is not a JSON Web Token.');
        const parts = text.trim().replace(/^Bearer\s+/i, '').split('.');
        const header = jsonPart(parts[0], 'header');
        const claims = jsonPart(parts[1], 'payload');
        const signature = parts[2] ? Pem.base64Decode(parts[2]) : new Uint8Array(0);
        const warnings = [];
        if (String(header.alg).toLowerCase() === 'none' || !parts[2]) warnings.push('The token is not signed (algorithm "none" or an empty signature).');
        return { header, claims, signatureBytes: signature ? signature.length : 0, warnings };
    }

    return { ageHeader, ageKeyFile, sshPublicKeys, opensshPrivateKey, looksLikeJwt, jwt };
});
