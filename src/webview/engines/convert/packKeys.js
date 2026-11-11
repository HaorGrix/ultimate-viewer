/* Extra key and certificate converters for the pack converter: an OpenSSH public key (.pub) to a PEM SubjectPublicKeyInfo and
 * back (RSA, Ed25519, ECDSA P-256 and P-384), a PEM bundle split into one PEM file per certificate (zip), and a JWT decoded to
 * JSON. Pure logic, no DOM, no network, no code from the file. Private key material is never converted: a file with a private
 * key block is refused whole, the same rule as keyConvert.js. A JWT signature is not verified.
 *
 * Classic script (window.UVPackKeys) and CommonJS for the Node tests. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(() => (typeof JSZip !== 'undefined' ? JSZip : null));
    else root.UVPackKeys = factory(() => root.JSZip);
})(typeof self !== 'undefined' ? self : this, function (zipOf) {
    'use strict';

    const MAX_BYTES = 8 * 1024 * 1024;
    const MAX_CERTS = 500;
    const MAX_JWT_BYTES = 64 * 1024;
    const PRIVATE = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/;
    const PRIVATE_MESSAGE = 'This file holds a private key. FileGrix never converts or exports private keys. Convert the certificate or public key file on its own.';

    class KeyPackError extends Error { constructor(message, code) { super(message); this.name = 'KeyPackError'; this.code = code || 'invalid'; } }
    const fail = (message, code) => { throw new KeyPackError(message, code || 'invalid'); };

    const latin1 = (bytes) => new TextDecoder('latin1').decode(bytes);
    const enc = (text) => new TextEncoder().encode(text);

    function checkInput(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
        if (PRIVATE.test(latin1(bytes))) fail(PRIVATE_MESSAGE, 'private-key');
    }

    function base64Bytes(text) {
        const clean = text.replace(/\s+/g, '');
        if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 === 1) return null;
        try {
            const raw = atob(clean);
            const out = new Uint8Array(raw.length);
            for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
            return out;
        } catch { return null; }
    }

    function base64Text(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        return btoa(s);
    }

    function armour(label, der) {
        const b64 = base64Text(der);
        const lines = [];
        for (let i = 0; i < b64.length; i += 64) lines.push(b64.slice(i, i + 64));
        return '-----BEGIN ' + label + '-----\n' + lines.join('\n') + '\n-----END ' + label + '-----\n';
    }

    // ---- DER --------------------------------------------------------------------------------------------------------------

    function derLength(n) {
        if (n < 128) return [n];
        const bytes = [];
        for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff);
        return [0x80 | bytes.length].concat(bytes);
    }
    function tlv(tag, ...parts) {
        let size = 0;
        for (const p of parts) size += p.length;
        const head = [tag].concat(derLength(size));
        const out = new Uint8Array(head.length + size);
        out.set(head, 0);
        let at = head.length;
        for (const p of parts) { out.set(p, at); at += p.length; }
        return out;
    }
    const unsignedInteger = (bytes) => {
        let i = 0;
        while (i < bytes.length - 1 && bytes[i] === 0) i++;
        const body = bytes.subarray(i);
        return tlv(0x02, body[0] & 0x80 ? Uint8Array.from([0, ...body]) : body);
    };

    /** One DER element at `at`: { tag, start, end }. Throws on a length that leaves the buffer. */
    function element(b, at) {
        if (at + 2 > b.length) fail('The key data is cut short.');
        const tag = b[at];
        let len = b[at + 1];
        let start = at + 2;
        if (len & 0x80) {
            const count = len & 0x7f;
            if (count === 0 || count > 4 || start + count > b.length) fail('The key data has an unreadable length.');
            len = 0;
            for (let i = 0; i < count; i++) len = len * 256 + b[start + i];
            start += count;
        }
        if (start + len > b.length) fail('The key data is cut short.');
        return { tag, start, end: start + len };
    }
    const children = (b, parent) => {
        const out = [];
        let at = parent.start;
        while (at < parent.end) {
            const e = element(b, at);
            out.push(e);
            at = e.end;
        }
        return out;
    };
    const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

    const OID_RSA = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01];
    const OID_ED25519 = [0x2b, 0x65, 0x70];
    const OID_EC = [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01];
    const CURVES = {
        'ecdsa-sha2-nistp256': { name: 'nistp256', oid: [0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07], point: 65 },
        'ecdsa-sha2-nistp384': { name: 'nistp384', oid: [0x2b, 0x81, 0x04, 0x00, 0x22], point: 97 },
    };

    // ---- OpenSSH public keys ---------------------------------------------------------------------------------------------

    function sshFields(blob) {
        const fields = [];
        let at = 0;
        while (at < blob.length) {
            if (at + 4 > blob.length) fail('The OpenSSH key data is cut short.');
            const len = ((blob[at] << 24) | (blob[at + 1] << 16) | (blob[at + 2] << 8) | blob[at + 3]) >>> 0;
            at += 4;
            if (len > blob.length - at) fail('The OpenSSH key data is cut short.');
            fields.push(blob.subarray(at, at + len));
            at += len;
        }
        return fields;
    }
    const sshString = (bytes) => {
        const out = new Uint8Array(4 + bytes.length);
        new DataView(out.buffer).setUint32(0, bytes.length, false);
        out.set(bytes, 4);
        return out;
    };
    const concat = (...parts) => {
        const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
        let at = 0;
        for (const p of parts) { out.set(p, at); at += p.length; }
        return out;
    };
    const sshMpint = (bytes) => {
        let i = 0;
        while (i < bytes.length && bytes[i] === 0) i++;
        const body = bytes.subarray(i);
        return sshString(body.length && body[0] & 0x80 ? Uint8Array.from([0, ...body]) : body);
    };

    /** OpenSSH public key text (.pub) to PEM SubjectPublicKeyInfo. */
    function sshToPem(bytes) {
        checkInput(bytes);
        const lines = latin1(bytes).split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
        if (lines.length !== 1) fail(lines.length === 0 ? 'The file holds no OpenSSH public key.' : 'This file holds ' + lines.length + ' keys. PEM holds one key, so split the file first.', 'shape');
        const tokens = lines[0].split(/\s+/);
        const at = tokens.findIndex((t) => /^(ssh-rsa|ssh-ed25519|ecdsa-sha2-nistp\d+|sk-[a-z0-9@.-]+|ssh-dss)$/.test(t));
        if (at < 0 || !tokens[at + 1]) fail('This is not an OpenSSH public key line (for example "ssh-ed25519 AAAA... comment").');
        const blob = base64Bytes(tokens[at + 1]);
        if (!blob) fail('The OpenSSH key is not valid base64.');
        const fields = sshFields(blob);
        const type = fields.length ? new TextDecoder('latin1').decode(fields[0]) : '';
        if (type !== tokens[at]) fail('The key type inside the key does not match its label.');
        let spki;
        if (type === 'ssh-rsa') {
            if (fields.length !== 3) fail('The RSA key has the wrong number of parts.');
            const algorithm = tlv(0x30, tlv(0x06, Uint8Array.from(OID_RSA)), Uint8Array.from([0x05, 0x00]));
            spki = tlv(0x30, algorithm, tlv(0x03, Uint8Array.from([0]), tlv(0x30, unsignedInteger(fields[2]), unsignedInteger(fields[1]))));
        } else if (type === 'ssh-ed25519') {
            if (fields.length !== 2 || fields[1].length !== 32) fail('The Ed25519 key is not 32 bytes long.');
            spki = tlv(0x30, tlv(0x30, tlv(0x06, Uint8Array.from(OID_ED25519))), tlv(0x03, Uint8Array.from([0]), fields[1]));
        } else if (CURVES[type]) {
            const curve = CURVES[type];
            if (fields.length !== 3 || new TextDecoder('latin1').decode(fields[1]) !== curve.name || fields[2].length !== curve.point || fields[2][0] !== 4) fail('The ECDSA key is not a valid ' + curve.name + ' point.');
            spki = tlv(0x30, tlv(0x30, tlv(0x06, Uint8Array.from(OID_EC)), tlv(0x06, Uint8Array.from(curve.oid))), tlv(0x03, Uint8Array.from([0]), fields[2]));
        } else fail('Keys of type "' + type.slice(0, 40) + '" cannot be converted here. RSA, Ed25519 and ECDSA P-256 and P-384 can.', 'unsupported');
        const warnings = [];
        if (tokens.length > at + 2) warnings.push('The key comment and any options before the key are dropped; PEM has no place for them.');
        return { data: enc(armour('PUBLIC KEY', spki)), ext: 'pem', warnings };
    }

    /** PEM SubjectPublicKeyInfo to an OpenSSH public key line. */
    function pemToSsh(bytes) {
        checkInput(bytes);
        const text = latin1(bytes);
        const blocks = Array.from(text.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g));
        if (blocks.length !== 1 || blocks[0][1] !== 'PUBLIC KEY') fail('Only a PEM file with exactly one "PUBLIC KEY" block can be converted to an OpenSSH key.', 'shape');
        const der = base64Bytes(blocks[0][2]);
        if (!der || der[0] !== 0x30) fail('The PEM block does not hold DER data.');
        const spki = element(der, 0);
        const [algorithm, bits] = children(der, spki);
        if (!algorithm || !bits || algorithm.tag !== 0x30 || bits.tag !== 0x03 || der[bits.start] !== 0) fail('This is not a public key (SubjectPublicKeyInfo).');
        const parts = children(der, algorithm);
        const oid = parts[0] && parts[0].tag === 0x06 ? der.subarray(parts[0].start, parts[0].end) : null;
        if (!oid) fail('The key algorithm is missing.');
        const key = der.subarray(bits.start + 1, bits.end);
        const label = (name) => sshString(enc(name));
        let blob;
        let type;
        if (sameBytes(oid, OID_RSA)) {
            const pair = element(key, 0);
            const [n, e] = children(key, pair);
            if (pair.tag !== 0x30 || !n || !e || n.tag !== 0x02 || e.tag !== 0x02) fail('The RSA key is not readable.');
            type = 'ssh-rsa';
            blob = concat(label(type), sshMpint(key.subarray(e.start, e.end)), sshMpint(key.subarray(n.start, n.end)));
        } else if (sameBytes(oid, OID_ED25519)) {
            if (key.length !== 32) fail('The Ed25519 key is not 32 bytes long.');
            type = 'ssh-ed25519';
            blob = concat(label(type), sshString(key));
        } else if (sameBytes(oid, OID_EC) && parts[1] && parts[1].tag === 0x06) {
            const curveOid = der.subarray(parts[1].start, parts[1].end);
            const found = Object.keys(CURVES).find((k) => sameBytes(curveOid, CURVES[k].oid));
            if (!found || key.length !== CURVES[found].point || key[0] !== 4) fail('Only ECDSA P-256 and P-384 keys can be converted.', 'unsupported');
            type = found;
            blob = concat(label(type), label(CURVES[found].name), sshString(key));
        } else fail('Only RSA, Ed25519 and ECDSA P-256 and P-384 public keys can be converted to OpenSSH.', 'unsupported');
        return { data: enc(type + ' ' + base64Text(blob) + '\n'), ext: 'txt', warnings: ['The key is written without a comment. Add one at the end of the line if your tools expect it.'] };
    }

    // ---- certificate bundle ----------------------------------------------------------------------------------------------

    const CERT_LABELS = ['CERTIFICATE', 'X509 CERTIFICATE', 'TRUSTED CERTIFICATE'];

    /** A PEM bundle split into one PEM file per certificate, in a zip. */
    async function splitBundle(bytes) {
        checkInput(bytes);
        const text = latin1(bytes);
        const blocks = Array.from(text.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g));
        if (blocks.length === 0) fail('The file holds no PEM blocks.');
        const certs = [];
        let skipped = 0;
        for (const block of blocks) {
            if (!CERT_LABELS.includes(block[1])) { skipped++; continue; }
            if (certs.length >= MAX_CERTS) fail('The bundle holds more than ' + MAX_CERTS + ' certificates.', 'too-large');
            const der = base64Bytes(block[2].replace(/^[^\n]*:[^\n]*\n/gm, ''));
            if (!der || der[0] !== 0x30) fail('Certificate ' + (certs.length + 1) + ' in the bundle is damaged.', 'corrupt');
            certs.push(der);
        }
        if (certs.length === 0) fail('The file holds no certificates.');
        const JSZip = zipOf();
        if (!JSZip) fail('The zip writer is not available in this editor.', 'unsupported');
        const zip = new JSZip();
        const width = Math.max(2, String(certs.length).length);
        const date = new Date(Date.UTC(1980, 0, 1));
        certs.forEach((der, i) => zip.file('certificate-' + String(i + 1).padStart(width, '0') + '.pem', armour('CERTIFICATE', der), { date }));
        const warnings = ['Each certificate is rewritten as its own PEM file named certificate-01.pem and so on, in the order of the bundle.'];
        if (skipped) warnings.push(skipped + ' block(s) that are not certificates (keys, requests, parameters) were left out.');
        zip.forEach((_path, entry) => { entry.date = new Date(Date.UTC(2000, 0, 1)); }); // a fixed entry date, so the same input gives the same bytes
        return { data: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), ext: 'zip', warnings };
    }

    // ---- JWT -------------------------------------------------------------------------------------------------------------

    function base64Url(part, what) {
        if (!/^[A-Za-z0-9_-]*$/.test(part)) fail('The ' + what + ' of the token is not base64url text.');
        const bytes = base64Bytes(part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4));
        if (!bytes) fail('The ' + what + ' of the token is not valid base64url.');
        return bytes;
    }

    function jsonPart(part, what) {
        let value;
        try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(base64Url(part, what))); } catch (error) {
            if (error instanceof KeyPackError) throw error;
            fail('The ' + what + ' of the token is not JSON.');
        }
        if (value === null || typeof value !== 'object' || Array.isArray(value)) fail('The ' + what + ' of the token is not a JSON object.');
        return value;
    }

    /** A JSON Web Token decoded to header, payload and the raw signature. The signature is not checked. */
    function jwtToJson(bytes) {
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
        if (bytes.length > MAX_JWT_BYTES) fail('The file is larger than a token can be (64 KB).', 'too-large');
        const token = latin1(bytes).trim().replace(/^bearer\s+/i, '').replace(/^["']|["']$/g, '');
        const parts = token.split('.');
        if (parts.length === 5) fail('This is an encrypted token (JWE). Its content cannot be read without the key.', 'unsupported');
        if (parts.length !== 3) fail('A signed token has three parts separated by dots; this file has ' + parts.length + '.');
        const header = jsonPart(parts[0], 'header');
        const payload = jsonPart(parts[1], 'payload');
        base64Url(parts[2], 'signature');
        const times = {};
        for (const claim of ['exp', 'iat', 'nbf', 'auth_time']) {
            const v = payload[claim];
            if (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 8.64e12) times[claim] = new Date(v * 1000).toISOString();
        }
        const out = { header, payload, signature: parts[2], times };
        const warnings = ['The signature is NOT verified, so the content may have been changed by anyone. Do not trust it.', 'Tokens are credentials. Treat the decoded file with the same care as the token.'];
        if (header.alg === 'none' || parts[2] === '') warnings.push('The token has no signature (algorithm "none").');
        return { data: enc(JSON.stringify(out, null, 2) + '\n'), ext: 'json', warnings };
    }

    return { KeyPackError, sshToPem, pemToSsh, splitBundle, jwtToJson };
});
