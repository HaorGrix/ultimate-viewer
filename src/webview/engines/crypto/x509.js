/* X.509 certificate, certificate request (CSR), public key, private key and PKCS#7 readers built on asn1.js. Each function
 * takes DER bytes and returns plain facts or throws Asn1Error / Error with a short sentence. Private keys are read only far
 * enough to report the algorithm and size: the secret numbers are never copied into the result.
 * Loaded as a classic script (window.UVKeysX509) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./asn1.js'), require('./oids.js'));
    else root.UVKeysX509 = factory(root.UVKeysAsn1, root.UVKeysOids);
})(typeof self !== 'undefined' ? self : this, function (A, O) {
    'use strict';

    const bad = (message) => new A.Asn1Error(message);
    const need = (cond, message) => { if (!cond) throw bad(message); };

    const KEY_USAGE = ['Digital Signature', 'Non Repudiation', 'Key Encipherment', 'Data Encipherment', 'Key Agreement', 'Certificate Sign', 'CRL Sign', 'Encipher Only', 'Decipher Only'];

    function algorithm(node) {
        need(A.isSequence(node) && node.children.length >= 1, 'An algorithm identifier is damaged.');
        const id = A.oid(node.children[0]);
        return { oid: id, name: O.name(id), params: node.children[1] || null };
    }

    /** "CN=example.com, O=Example" in the order stored in the file. */
    function name(node) {
        need(A.isSequence(node), 'A name is damaged.');
        const parts = [];
        for (const rdn of node.children.slice(0, 64)) {
            need(A.isSet(rdn), 'A name is damaged.');
            parts.push(rdn.children.slice(0, 8).map((atv) => {
                need(A.isSequence(atv) && atv.children.length === 2, 'A name is damaged.');
                const key = A.oid(atv.children[0]);
                const value = A.string(atv.children[1]);
                return O.name(key) + '=' + (value === null ? '(' + A.hex(A.content(atv.children[1]), '', 32) + ')' : value);
            }).join(' + '));
        }
        return parts.join(', ');
    }

    function ipText(b) {
        if (b.length === 4) return Array.from(b).join('.');
        if (b.length === 16) {
            const groups = [];
            for (let i = 0; i < 16; i += 2) groups.push(((b[i] << 8) | b[i + 1]).toString(16));
            return groups.join(':');
        }
        return A.hex(b, ':', 64);
    }

    /** GeneralName list: [{ type, value }]. */
    function generalNames(sequence) {
        const out = [];
        for (const n of sequence.children.slice(0, 500)) {
            if (n.cls !== 2) continue;
            const text = () => Array.from(A.content(n).subarray(0, 2048), (c) => String.fromCharCode(c)).join('').replace(/[^\x20-\x7e]/g, '�'); // eslint-disable-line no-control-regex
            switch (n.tag) {
                case 1: out.push({ type: 'Email', value: text() }); break;
                case 2: out.push({ type: 'DNS', value: text() }); break;
                case 4: try { out.push({ type: 'Directory', value: name(A.parse(A.content(n)).node) }); } catch { out.push({ type: 'Directory', value: '(not decoded)' }); } break;
                case 6: out.push({ type: 'URI', value: text() }); break;
                case 7: out.push({ type: 'IP', value: ipText(A.content(n)) }); break;
                case 0: out.push({ type: 'Other name', value: '(not decoded)' }); break;
                case 8: try { out.push({ type: 'Registered ID', value: A.oid({ cls: 0, tag: 6, constructed: false, data: n.data, start: n.start, end: n.end }) }); } catch { out.push({ type: 'Registered ID', value: '(not decoded)' }); } break;
                default: out.push({ type: 'Other', value: '(not decoded)' });
            }
        }
        return out;
    }

    function uriList(node, found) {
        if (found.length >= 20 || !node.children) return;
        for (const c of node.children) {
            if (c.cls === 2 && c.tag === 6 && !c.constructed) found.push(Array.from(A.content(c).subarray(0, 1024), (ch) => String.fromCharCode(ch)).join('').replace(/[^\x20-\x7e]/g, '�')); // eslint-disable-line no-control-regex
            else uriList(c, found);
        }
    }

    /** One extension: { oid, name, critical, value } where value holds the decoded parts this viewer shows. */
    function extension(node) {
        need(A.isSequence(node) && node.children.length >= 2, 'An extension is damaged.');
        const id = A.oid(node.children[0]);
        const critical = node.children.length === 3 && node.children[1].cls === 0 && node.children[1].tag === 1 && A.content(node.children[1])[0] !== 0;
        const valueNode = node.children[node.children.length - 1];
        need(A.isUniversal(valueNode, 4), 'An extension value is damaged.');
        const result = { oid: id, name: O.name(id), critical, value: null };
        let inner;
        try { inner = A.parse(A.octets(valueNode)).node; } catch { return result; }
        try {
            switch (id) {
                case '2.5.29.19': {
                    const ca = inner.children.length > 0 && inner.children[0].tag === 1 && A.content(inner.children[0])[0] !== 0;
                    const lenNode = inner.children.find((c) => A.isUniversal(c, 2));
                    result.value = { ca, pathLength: lenNode ? A.integerNumber(lenNode) : null };
                    break;
                }
                case '2.5.29.15': {
                    const bits = A.bitString(inner);
                    const usages = [];
                    KEY_USAGE.forEach((label, i) => { if (bits.bytes[i >> 3] !== undefined && (bits.bytes[i >> 3] & (0x80 >> (i & 7))) !== 0) usages.push(label); });
                    result.value = { usages };
                    break;
                }
                case '2.5.29.37':
                    result.value = { purposes: inner.children.slice(0, 40).map((c) => O.name(A.oid(c))) };
                    break;
                case '2.5.29.17':
                case '2.5.29.18':
                    result.value = { names: generalNames(inner) };
                    break;
                case '2.5.29.14':
                    result.value = { keyId: A.hex(A.octets(inner), ':', 64) };
                    break;
                case '2.5.29.35': {
                    const k = inner.children.find((c) => c.cls === 2 && c.tag === 0 && !c.constructed);
                    result.value = { keyId: k ? A.hex(A.content(k), ':', 64) : '' };
                    break;
                }
                case '1.3.6.1.5.5.7.1.1':
                    result.value = { access: inner.children.slice(0, 20).map((d) => {
                        const uris = [];
                        uriList({ children: d.children.slice(1) }, uris);
                        return { method: O.name(A.oid(d.children[0])), location: uris[0] || '' };
                    }) };
                    break;
                case '2.5.29.31': {
                    const uris = [];
                    uriList(inner, uris);
                    result.value = { uris };
                    break;
                }
                default:
            }
        } catch {
            result.value = null;
        }
        return result;
    }

    function extensionList(sequence) {
        need(A.isSequence(sequence), 'The extensions are damaged.');
        return sequence.children.slice(0, 100).map(extension);
    }

    /** Facts about a SubjectPublicKeyInfo element: algorithm, size, curve; plus the DER bytes for fingerprints. */
    function publicKey(spki) {
        need(A.isSequence(spki) && spki.children.length === 2, 'A public key is damaged.');
        const alg = algorithm(spki.children[0]);
        const info = { algorithm: alg.name, oid: alg.oid, bits: 0, curve: '', der: A.raw(spki) };
        const bits = A.bitString(spki.children[1]);
        if (alg.oid === '1.2.840.113549.1.1.1' || alg.oid === '1.2.840.113549.1.1.10') {
            const rsa = A.parse(bits.bytes).node;
            need(A.isSequence(rsa) && rsa.children.length >= 2, 'An RSA public key is damaged.');
            info.bits = A.bitLength(A.integerBytes(rsa.children[0]));
            info.exponent = A.integerNumber(rsa.children[1]);
        } else if (alg.oid === '1.2.840.10045.2.1') {
            need(alg.params && A.isUniversal(alg.params, 6), 'The curve is not named.');
            const curve = A.oid(alg.params);
            info.curve = O.name(curve);
            info.bits = O.CURVE_BITS[curve] || 0;
        } else if (alg.oid === '1.2.840.10040.4.1') {
            need(alg.params && A.isSequence(alg.params) && alg.params.children.length === 3, 'DSA parameters are damaged.');
            info.bits = A.bitLength(A.integerBytes(alg.params.children[0]));
        } else if (alg.oid === '1.3.101.112' || alg.oid === '1.3.101.110') {
            info.bits = 256;
        } else if (alg.oid === '1.3.101.113') {
            info.bits = 456;
        } else if (alg.oid === '1.3.101.111') {
            info.bits = 448;
        }
        return info;
    }

    /** A certificate (DER). */
    function certificate(bytes) {
        const root = A.parse(bytes).node;
        need(A.isSequence(root) && root.children.length === 3, 'This is not a certificate.');
        const tbs = root.children[0];
        need(A.isSequence(tbs), 'This is not a certificate.');
        let i = 0;
        let version = 1;
        if (A.isContext(tbs.children[0], 0)) {
            version = A.integerNumber(tbs.children[0].children[0]) + 1;
            i = 1;
        }
        const c = tbs.children;
        need(c.length >= i + 6, 'This is not a certificate.');
        const serial = A.integerBytes(c[i]);
        const sigAlg = algorithm(c[i + 1]);
        const validity = c[i + 3];
        need(A.isSequence(validity) && validity.children.length === 2, 'The validity period is damaged.');
        const notBefore = A.time(validity.children[0]);
        const notAfter = A.time(validity.children[1]);
        need(notBefore && notAfter, 'The validity dates are damaged.');
        const issuer = name(c[i + 2]);
        const subject = name(c[i + 4]);
        const result = {
            version, serialHex: A.hex(serial, ':', 40), signatureAlgorithm: sigAlg.name, signatureOid: sigAlg.oid,
            signatureBits: A.bitString(root.children[2]).bytes.length * 8,
            issuer, subject, notBefore, notAfter, publicKey: publicKey(c[i + 5]), extensions: [],
            selfSigned: issuer === subject, der: A.raw(root),
        };
        const ext = c.slice(i + 6).find((n) => A.isContext(n, 3));
        if (ext && ext.children.length === 1) result.extensions = extensionList(ext.children[0]);
        return result;
    }

    /** A PKCS#10 certificate request (DER). The challenge password, if any, is reported as present and never read. */
    function certificateRequest(bytes) {
        const root = A.parse(bytes).node;
        need(A.isSequence(root) && root.children.length === 3, 'This is not a certificate request.');
        const info = root.children[0];
        need(A.isSequence(info) && info.children.length >= 3 && A.isUniversal(info.children[0], 2), 'This is not a certificate request.');
        const sigAlg = algorithm(root.children[1]);
        const result = {
            version: A.integerNumber(info.children[0]) + 1, subject: name(info.children[1]), publicKey: publicKey(info.children[2]),
            signatureAlgorithm: sigAlg.name, signatureOid: sigAlg.oid, extensions: [], hasChallengePassword: false,
        };
        const attrs = info.children.find((n) => A.isContext(n, 0));
        for (const attr of attrs ? attrs.children.slice(0, 20) : []) {
            if (!A.isSequence(attr) || attr.children.length < 2) continue;
            const id = A.oid(attr.children[0]);
            if (id === '1.2.840.113549.1.9.14' && attr.children[1].children.length > 0) result.extensions = extensionList(attr.children[1].children[0]);
            else if (id === '1.2.840.113549.1.9.7') result.hasChallengePassword = true;
        }
        return result;
    }

    /**
     * Describes a private key without copying any secret number. Accepts PKCS#8, PKCS#1 (RSA), SEC1 (EC) and encrypted PKCS#8.
     * Returns { encrypted, algorithm, bits, curve, detail }.
     */
    function privateKey(bytes) {
        const root = A.parse(bytes).node;
        need(A.isSequence(root) && root.children.length >= 2, 'This is not a private key.');
        const [a, b, c] = root.children;
        if (A.isSequence(a) && A.isUniversal(b, 4) && root.children.length === 2) {
            const alg = algorithm(a);
            const detail = [];
            if (alg.oid === '1.2.840.113549.1.5.13' && alg.params && A.isSequence(alg.params)) detail.push(...pbes2(alg.params));
            return { encrypted: true, algorithm: '', encryption: alg.name, bits: 0, curve: '', detail };
        }
        if (A.isUniversal(a, 2) && A.isSequence(b) && A.isUniversal(c, 4)) {
            const alg = algorithm(b);
            const info = { encrypted: false, algorithm: alg.name, bits: 0, curve: '', detail: [] };
            if (alg.oid === '1.2.840.113549.1.1.1' || alg.oid === '1.2.840.113549.1.1.10') {
                info.bits = rsaBits(A.octets(c));
            } else if (alg.oid === '1.2.840.10045.2.1') {
                const curve = alg.params && A.isUniversal(alg.params, 6) ? A.oid(alg.params) : '';
                info.curve = curve ? O.name(curve) : '';
                info.bits = O.CURVE_BITS[curve] || 0;
            } else if (alg.oid === '1.3.101.112' || alg.oid === '1.3.101.110') {
                info.bits = 256;
            } else if (alg.oid === '1.3.101.113') {
                info.bits = 456;
            } else if (alg.oid === '1.3.101.111') {
                info.bits = 448;
            } else if (alg.oid === '1.2.840.10040.4.1' && alg.params && A.isSequence(alg.params) && alg.params.children.length === 3) {
                info.bits = A.bitLength(A.integerBytes(alg.params.children[0]));
            }
            return info;
        }
        if (A.isUniversal(a, 2) && A.isUniversal(b, 2) && root.children.length >= 9) {
            return { encrypted: false, algorithm: 'RSA', bits: A.bitLength(A.integerBytes(b)), curve: '', detail: [] };
        }
        if (A.isUniversal(a, 2) && A.isUniversal(b, 4)) {
            const params = root.children.find((n) => A.isContext(n, 0));
            const curve = params && params.children.length === 1 && A.isUniversal(params.children[0], 6) ? A.oid(params.children[0]) : '';
            return { encrypted: false, algorithm: 'EC', bits: O.CURVE_BITS[curve] || 0, curve: curve ? O.name(curve) : '', detail: [] };
        }
        if (A.isUniversal(a, 2) && root.children.length === 6 && root.children.every((n) => A.isUniversal(n, 2))) {
            return { encrypted: false, algorithm: 'DSA', bits: A.bitLength(A.integerBytes(b)), curve: '', detail: [] };
        }
        throw bad('This is not a private key format this viewer knows.');
    }

    function rsaBits(pkcs1) {
        const rsa = A.parse(pkcs1).node;
        need(A.isSequence(rsa) && rsa.children.length >= 2, 'An RSA private key is damaged.');
        return A.bitLength(A.integerBytes(rsa.children[1]));
    }

    /** Lines describing PBES2 parameters (key derivation and cipher); read only, nothing is derived. */
    function pbes2(params) {
        const lines = [];
        try {
            const kdf = params.children[0];
            const enc = params.children[1];
            const kdfParams = kdf.children[1];
            const iterNode = kdfParams.children.find((n, k) => k > 0 && A.isUniversal(n, 2));
            lines.push('Key derivation: ' + O.name(A.oid(kdf.children[0])) + (iterNode ? ', ' + A.integerNumber(iterNode) + ' iterations' : ''));
            const prf = kdfParams.children.find((n) => A.isSequence(n));
            if (prf) lines.push('Pseudo-random function: ' + O.name(A.oid(prf.children[0])));
            lines.push('Cipher: ' + O.name(A.oid(enc.children[0])));
        } catch {
            lines.push('Encryption parameters not decoded');
        }
        return lines;
    }

    /** The certificates inside a PKCS#7 SignedData file (a ".p7b" chain). */
    function pkcs7Certificates(bytes) {
        const root = A.parse(bytes).node;
        need(A.isSequence(root) && root.children.length === 2 && A.oid(root.children[0]) === '1.2.840.113549.1.7.2', 'This is not a PKCS#7 file.');
        const signed = root.children[1].children[0];
        need(signed && A.isSequence(signed), 'This is not a PKCS#7 file.');
        const certs = signed.children.find((n) => A.isContext(n, 0));
        return certs ? certs.children.slice(0, 200).map((c) => A.raw(c)) : [];
    }

    return { algorithm, name, extension, publicKey, certificate, certificateRequest, privateKey, pbes2, pkcs7Certificates, KEY_USAGE };
});
