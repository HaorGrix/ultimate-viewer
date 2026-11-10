/* OpenPGP packet summary (RFC 4880 and the packet framing of RFC 9580). Lists the packets of a key, signature or encrypted
 * message: tag, size and the facts that are safe to show (algorithm, key size, creation time, user ids, key ids, signature
 * type). The secret part of a secret key packet is never read: it is reported as "secret key present (not shown)".
 * The input is hostile: packet count, nesting of subpackets and every length are capped.
 * Loaded as a classic script (window.UVKeysPgp) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.UVKeysPgp = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const MAX_PACKETS = 2000;

    const TAGS = {
        1: 'Public-key encrypted session key', 2: 'Signature', 3: 'Symmetric-key encrypted session key', 4: 'One-pass signature',
        5: 'Secret key', 6: 'Public key', 7: 'Secret subkey', 8: 'Compressed data', 9: 'Symmetrically encrypted data', 10: 'Marker',
        11: 'Literal data', 12: 'Trust', 13: 'User ID', 14: 'Public subkey', 17: 'User attribute', 18: 'Encrypted and integrity protected data',
        19: 'Modification detection code', 20: 'AEAD encrypted data',
    };
    const PUBLIC_ALGORITHMS = {
        1: 'RSA', 2: 'RSA (encrypt only)', 3: 'RSA (sign only)', 16: 'ElGamal', 17: 'DSA', 18: 'ECDH', 19: 'ECDSA', 22: 'EdDSA', 25: 'X25519', 26: 'X448', 27: 'Ed25519', 28: 'Ed448',
    };
    const HASHES = { 1: 'MD5', 2: 'SHA-1', 3: 'RIPEMD-160', 8: 'SHA-256', 9: 'SHA-384', 10: 'SHA-512', 11: 'SHA-224', 12: 'SHA3-256', 14: 'SHA3-512' };
    const SIGNATURE_TYPES = {
        0x00: 'Binary document', 0x01: 'Text document', 0x02: 'Standalone', 0x10: 'Certification (generic)', 0x11: 'Certification (persona)', 0x12: 'Certification (casual)',
        0x13: 'Certification (positive)', 0x18: 'Subkey binding', 0x19: 'Primary key binding', 0x1f: 'Direct key', 0x20: 'Key revocation', 0x28: 'Subkey revocation',
        0x30: 'Certification revocation', 0x40: 'Timestamp',
    };
    const CURVES = {
        '2a8648ce3d030107': 'P-256', '2b81040022': 'P-384', '2b81040023': 'P-521', '2b8104000a': 'secp256k1',
        '2b06010401da470f01': 'Ed25519', '2b060104019755010501': 'Curve25519', '2b2403030208010107': 'brainpoolP256r1',
    };

    const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
    const iso = (seconds) => new Date(seconds * 1000).toISOString().slice(0, 10);

    /** Reads packet headers. Returns { packets: [{ tag, start, length, partial }], truncated, error }. Bodies are slices of `bytes`. */
    function packets(bytes) {
        const out = [];
        let pos = 0;
        let error = '';
        while (pos < bytes.length && out.length < MAX_PACKETS) {
            const first = bytes[pos];
            if ((first & 0x80) === 0) { error = 'The data at byte ' + pos + ' is not an OpenPGP packet.'; break; }
            let tag;
            let length;
            let header;
            let partial = false;
            if (first & 0x40) {
                tag = first & 0x3f;
                if (pos + 1 >= bytes.length) { error = 'A packet header is cut short.'; break; }
                const l = bytes[pos + 1];
                if (l < 192) { length = l; header = 2; } else if (l < 224) {
                    if (pos + 2 >= bytes.length) { error = 'A packet header is cut short.'; break; }
                    length = ((l - 192) << 8) + bytes[pos + 2] + 192; header = 3;
                } else if (l === 255) {
                    if (pos + 5 >= bytes.length) { error = 'A packet header is cut short.'; break; }
                    length = ((bytes[pos + 2] * 16777216) + (bytes[pos + 3] << 16) + (bytes[pos + 4] << 8) + bytes[pos + 5]); header = 6;
                } else {
                    // Partial body lengths: the chunks run until a final length; the size is the sum of all of them.
                    partial = true;
                    let at = pos + 1;
                    let total = 0;
                    let first_chunk = true;
                    for (;;) {
                        if (at >= bytes.length) { error = 'A partial packet is cut short.'; break; }
                        const pl = bytes[at];
                        if (pl >= 224 && pl < 255) { const chunk = 1 << (pl & 0x1f); total += chunk; at += 1 + chunk; first_chunk = false; continue; }
                        let chunk;
                        let h;
                        if (pl < 192) { chunk = pl; h = 1; } else if (pl < 224) { chunk = ((pl - 192) << 8) + (bytes[at + 1] || 0) + 192; h = 2; } else { chunk = (bytes[at + 1] * 16777216) + (bytes[at + 2] << 16) + (bytes[at + 3] << 8) + bytes[at + 4]; h = 5; }
                        total += chunk;
                        at += h + chunk;
                        break;
                    }
                    if (error || first_chunk && total === 0 && at > bytes.length) break;
                    out.push({ tag, start: pos + 2, length: total, partial, whole: Math.min(at, bytes.length) - pos });
                    pos = at;
                    continue;
                }
            } else {
                tag = (first >> 2) & 0x0f;
                const lt = first & 3;
                if (lt === 0) { length = bytes[pos + 1]; header = 2; } else if (lt === 1) { length = (bytes[pos + 1] << 8) | bytes[pos + 2]; header = 3; } else if (lt === 2) {
                    length = (bytes[pos + 1] * 16777216) + (bytes[pos + 2] << 16) + (bytes[pos + 3] << 8) + bytes[pos + 4]; header = 5;
                } else { length = bytes.length - pos - 1; header = 1; }
            }
            if (Number.isNaN(length) || pos + header + length > bytes.length) { error = 'A ' + (TAGS[tag] ? TAGS[tag].toLowerCase() + ' packet' : 'packet') + ' is cut short.'; out.push({ tag, start: pos + header, length: Math.max(0, bytes.length - pos - header), partial: false, whole: bytes.length - pos, cut: true }); break; }
            out.push({ tag, start: pos + header, length, partial, whole: header + length });
            pos += header + length;
        }
        return { packets: out, truncated: pos < bytes.length && out.length >= MAX_PACKETS, error };
    }

    /** Reads an MPI (2-byte bit count then the number). Returns { bits, next } or null. */
    function mpi(body, pos) {
        if (pos + 2 > body.length) return null;
        const bits = (body[pos] << 8) | body[pos + 1];
        const size = Math.ceil(bits / 8);
        if (pos + 2 + size > body.length) return null;
        return { bits, next: pos + 2 + size };
    }

    /** Facts about a key packet. `digest` is an async SHA-1 function for the version 4 fingerprint. */
    async function keyFacts(body, secret, digest) {
        if (body.length < 6) return { note: 'The key packet is too short.' };
        const version = body[0];
        const facts = { version, created: iso((body[1] * 16777216) + (body[2] << 16) + (body[3] << 8) + body[4]), algorithm: '', bits: 0, curve: '', fingerprint: '', protectedSecret: null };
        if (version !== 4) {
            facts.algorithm = PUBLIC_ALGORITHMS[body[5]] || 'algorithm ' + body[5];
            facts.note = 'Version ' + version + ' key: only the basics are read.';
            return facts;
        }
        const algo = body[5];
        facts.algorithm = PUBLIC_ALGORITHMS[algo] || 'algorithm ' + algo;
        let pos = 6;
        const mpis = (count) => {
            let first = null;
            for (let i = 0; i < count; i++) {
                const m = mpi(body, pos);
                if (!m) return false;
                if (i === 0) first = m.bits;
                pos = m.next;
            }
            facts.bits = first;
            return true;
        };
        let ok = false;
        if (algo === 1 || algo === 2 || algo === 3) ok = mpis(2);
        else if (algo === 17) { ok = mpis(4); } else if (algo === 16) ok = mpis(3);
        else if (algo === 19 || algo === 22 || algo === 18) {
            const n = body[pos];
            const oid = body.subarray(pos + 1, pos + 1 + n);
            facts.curve = CURVES[hex(oid).toLowerCase()] || 'curve ' + hex(oid);
            facts.bits = facts.curve === 'P-256' ? 256 : facts.curve === 'P-384' ? 384 : facts.curve === 'P-521' ? 521 : facts.curve === 'Ed25519' || facts.curve === 'Curve25519' || facts.curve === 'secp256k1' ? 256 : 0;
            pos += 1 + n;
            const curveBits = facts.bits;
            ok = mpis(1);
            facts.bits = curveBits;
            if (ok && algo === 18) { const kdf = body[pos]; ok = kdf !== undefined && pos + 1 + kdf <= body.length; pos += 1 + (kdf || 0); }
        } else if (algo === 25 || algo === 27) { facts.bits = 256; pos += 32; ok = pos <= body.length; } else if (algo === 26) { facts.bits = 448; pos += 56; ok = pos <= body.length; } else if (algo === 28) { facts.bits = 456; pos += 57; ok = pos <= body.length; }
        if (ok && digest) {
            const publicPart = body.subarray(0, pos);
            const material = new Uint8Array(3 + publicPart.length);
            material[0] = 0x99;
            material[1] = publicPart.length >> 8;
            material[2] = publicPart.length & 0xff;
            material.set(publicPart, 3);
            facts.fingerprint = hex(await digest('SHA-1', material));
        }
        if (secret && ok) facts.protectedSecret = body[pos] !== 0;
        return facts;
    }

    function subpacketFacts(area) {
        const out = { created: '', issuerKeyId: '' };
        let pos = 0;
        let count = 0;
        while (pos < area.length && count++ < 60) {
            let len = area[pos++];
            if (len >= 192 && len < 255) len = ((len - 192) << 8) + (area[pos++] || 0) + 192;
            else if (len === 255) { len = (area[pos] * 16777216) + (area[pos + 1] << 16) + (area[pos + 2] << 8) + area[pos + 3]; pos += 4; }
            if (!(len >= 1) || pos + len > area.length) break;
            const type = area[pos] & 0x7f;
            const data = area.subarray(pos + 1, pos + len);
            if (type === 2 && data.length === 4) out.created = iso((data[0] * 16777216) + (data[1] << 16) + (data[2] << 8) + data[3]);
            if (type === 16 && data.length === 8) out.issuerKeyId = hex(data);
            if (type === 33 && data.length >= 9 && !out.issuerKeyId) out.issuerKeyId = hex(data.subarray(1)).slice(-16);
            pos += len;
        }
        return out;
    }

    /** One line for each packet. `digest(algorithm, bytes)` returns a Promise of the hash bytes. */
    async function summarize(bytes, digest) {
        const { packets: list, truncated, error } = packets(bytes);
        const lines = [];
        const keys = [];
        const userIds = [];
        for (const p of list) {
            const body = bytes.subarray(p.start, p.start + p.length);
            const label = TAGS[p.tag] || 'Packet type ' + p.tag;
            const line = { tag: p.tag, label, size: p.length, detail: '' };
            try {
                if (p.tag === 5 || p.tag === 6 || p.tag === 7 || p.tag === 14) {
                    const secret = p.tag === 5 || p.tag === 7;
                    const f = await keyFacts(body, secret, digest);
                    keys.push(Object.assign({ tag: p.tag, label }, f));
                    line.detail = [f.algorithm, f.bits ? f.bits + ' bits' : '', f.curve, f.created ? 'created ' + f.created : '', f.fingerprint ? 'fingerprint ' + f.fingerprint : '']
                        .filter(Boolean).join(', ');
                    if (secret) line.detail += (line.detail ? ', ' : '') + 'secret key present (not shown)' + (f.protectedSecret === false ? ', not password protected' : '');
                } else if (p.tag === 13) {
                    // eslint-disable-next-line no-control-regex
                    const text = new TextDecoder('utf-8').decode(body.subarray(0, 512)).replace(/[\u0000-\u001f\u007f-\u009f]/g, '�');
                    userIds.push(text);
                    line.detail = text;
                } else if (p.tag === 2 && body[0] === 4 && body.length > 6) {
                    const hashedLength = (body[4] << 8) | body[5];
                    const facts = subpacketFacts(body.subarray(6, 6 + hashedLength));
                    const unhashedAt = 6 + hashedLength;
                    const unhashed = body.length > unhashedAt + 2 ? subpacketFacts(body.subarray(unhashedAt + 2, unhashedAt + 2 + ((body[unhashedAt] << 8) | body[unhashedAt + 1]))) : { issuerKeyId: '' };
                    line.detail = [SIGNATURE_TYPES[body[1]] || 'type ' + body[1], PUBLIC_ALGORITHMS[body[2]] || 'algorithm ' + body[2], HASHES[body[3]] || 'hash ' + body[3],
                        facts.created ? 'created ' + facts.created : '', (facts.issuerKeyId || unhashed.issuerKeyId) ? 'key ID ' + (facts.issuerKeyId || unhashed.issuerKeyId) : ''].filter(Boolean).join(', ');
                } else if (p.tag === 2 && body[0] === 3 && body.length >= 19) {
                    line.detail = [SIGNATURE_TYPES[body[2]] || 'type ' + body[2], 'key ID ' + hex(body.subarray(7, 15)), PUBLIC_ALGORITHMS[body[15]] || 'algorithm ' + body[15], HASHES[body[16]] || 'hash ' + body[16]].join(', ');
                } else if (p.tag === 1 && body[0] === 3 && body.length >= 10) {
                    const id = hex(body.subarray(1, 9));
                    line.detail = (id === '0000000000000000' ? 'hidden recipient' : 'key ID ' + id) + ', ' + (PUBLIC_ALGORITHMS[body[9]] || 'algorithm ' + body[9]);
                } else if (p.tag === 8) {
                    line.detail = ['uncompressed', 'ZIP', 'ZLIB', 'BZip2'][body[0]] || 'algorithm ' + body[0];
                } else if (p.tag === 4 && body.length >= 13) {
                    line.detail = [SIGNATURE_TYPES[body[1]] || 'type ' + body[1], HASHES[body[2]] || 'hash ' + body[2], 'key ID ' + hex(body.subarray(4, 12))].join(', ');
                }
            } catch (e) {
                line.detail = 'not decoded';
            }
            if (p.cut) line.detail = (line.detail ? line.detail + ', ' : '') + 'cut short';
            lines.push(line);
        }
        return { lines, keys, userIds, truncated, error };
    }

    return { TAGS, packets, summarize, mpi };
});
