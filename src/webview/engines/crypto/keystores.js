/* Key store structure readers: PKCS#12 (.p12, .pfx) and Java KeyStore (.jks). They show what the file holds and how it is
 * protected. Nothing is decrypted: encrypted parts are reported as encrypted with their algorithm, and no password is
 * asked for, because a wrong or partial decryption would be worse than none. Private keys are reported by algorithm and
 * size only (see x509.privateKey). The input is hostile: every count and length is capped.
 * Loaded as a classic script (window.UVKeysStores) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./asn1.js'), require('./oids.js'), require('./x509.js'));
    else root.UVKeysStores = factory(root.UVKeysAsn1, root.UVKeysOids, root.UVKeysX509);
})(typeof self !== 'undefined' ? self : this, function (A, O, X) {
    'use strict';

    const bad = (message) => new A.Asn1Error(message);
    const need = (cond, message) => { if (!cond) throw bad(message); };
    const MAX_BAGS = 500;

    /** True when the DER looks like a PFX: SEQUENCE { INTEGER 3, SEQUENCE { OID data or signedData, ... }, ... }. */
    function isPkcs12(bytes) {
        try {
            const root = A.parse(bytes).node;
            if (!A.isSequence(root) || root.children.length < 2) return false;
            if (!A.isUniversal(root.children[0], 2) || A.integerNumber(root.children[0]) !== 3) return false;
            const info = root.children[1];
            if (!A.isSequence(info) || info.children.length === 0) return false;
            const id = A.oid(info.children[0]);
            return id === '1.2.840.113549.1.7.1' || id === '1.2.840.113549.1.7.2';
        } catch {
            return false;
        }
    }

    /** Explicit [0] wrapper of a ContentInfo: returns the single element inside. */
    const explicitContent = (info) => {
        const wrapper = info.children[1];
        need(wrapper && A.isContext(wrapper, 0) && wrapper.children && wrapper.children.length === 1, 'A container is damaged.');
        return wrapper.children[0];
    };

    function attributes(set) {
        const out = { friendlyName: '', localKeyId: '' };
        if (!set || !A.isSet(set)) return out;
        for (const attr of set.children.slice(0, 20)) {
            try {
                const id = A.oid(attr.children[0]);
                const value = attr.children[1].children[0];
                if (id === '1.2.840.113549.1.9.20') out.friendlyName = A.string(value) || '';
                else if (id === '1.2.840.113549.1.9.21') out.localKeyId = A.hex(A.octets(value), ':', 32);
            } catch { /* an unreadable attribute is left out */ }
        }
        return out;
    }

    function bag(node) {
        need(A.isSequence(node) && node.children.length >= 2, 'A bag is damaged.');
        const id = A.oid(node.children[0]);
        const value = node.children[1].children && node.children[1].children[0];
        const attrs = attributes(node.children[2]);
        const result = { type: O.name(id), friendlyName: attrs.friendlyName, localKeyId: attrs.localKeyId, certificate: null, key: null, error: '' };
        try {
            if (id === '1.2.840.113549.1.12.10.1.3') {
                const cert = value.children[1].children[0];
                if (A.oid(value.children[0]) === '1.2.840.113549.1.9.22.1') result.certificate = X.certificate(A.octets(cert));
                else result.error = 'Certificate type not decoded';
            } else if (id === '1.2.840.113549.1.12.10.1.1' || id === '1.2.840.113549.1.12.10.1.2') {
                result.key = X.privateKey(A.raw(value));
            }
        } catch (error) {
            result.error = error instanceof Error ? error.message : 'Not decoded';
        }
        return result;
    }

    function safeContents(bytes) {
        const seq = A.parse(bytes).node;
        need(A.isSequence(seq), 'A bag list is damaged.');
        return seq.children.slice(0, MAX_BAGS).map(bag);
    }

    /** Facts about the encryption of an EncryptedData container or a MAC. */
    function encryption(algNode) {
        const alg = X.algorithm(algNode);
        const lines = [];
        const p = alg.params;
        try {
            if (alg.oid === '1.2.840.113549.1.5.13' && p) lines.push(...X.pbes2(p));
            else if (p && A.isSequence(p) && p.children.length === 2 && A.isUniversal(p.children[1], 2)) lines.push(A.integerNumber(p.children[1]) + ' iterations');
        } catch { /* parameters are optional detail */ }
        return { algorithm: alg.name, lines };
    }

    /** Reads a PKCS#12 file. Returns { version, mac, containers, notes }. */
    function pkcs12(bytes) {
        const root = A.parse(bytes).node;
        need(isPkcs12(bytes), 'This is not a PKCS#12 file.');
        const result = { version: A.integerNumber(root.children[0]), mac: null, containers: [], notes: [] };
        const mac = root.children[2];
        if (mac && A.isSequence(mac) && mac.children.length >= 2) {
            try {
                const digestInfo = mac.children[0];
                const iterNode = mac.children[3];
                result.mac = { algorithm: O.name(A.oid(digestInfo.children[0].children[0])), iterations: iterNode ? A.integerNumber(iterNode) : 1 };
            } catch { result.mac = { algorithm: 'not decoded', iterations: 0 }; }
        }
        const info = root.children[1];
        if (A.oid(info.children[0]) !== '1.2.840.113549.1.7.1') {
            result.notes.push('The file is signed with a public key instead of a password; its contents are not decoded.');
            return result;
        }
        const safe = A.parse(A.octets(explicitContent(info))).node;
        need(A.isSequence(safe), 'The container list is damaged.');
        for (const contentInfo of safe.children.slice(0, 50)) {
            const type = A.oid(contentInfo.children[0]);
            if (type === '1.2.840.113549.1.7.1') {
                try {
                    result.containers.push({ encrypted: false, encryption: null, bags: safeContents(A.octets(explicitContent(contentInfo))) });
                } catch (error) {
                    result.containers.push({ encrypted: false, encryption: null, bags: [], error: error instanceof Error ? error.message : 'Not decoded' });
                }
            } else if (type === '1.2.840.113549.1.7.6') {
                const enc = explicitContent(contentInfo).children[1];
                result.containers.push({ encrypted: true, encryption: encryption(enc.children[1]), bags: [] });
            } else {
                result.containers.push({ encrypted: false, encryption: null, bags: [], error: 'Container type ' + O.name(type) + ' not decoded' });
            }
        }
        return result;
    }

    // ---- Java KeyStore -----------------------------------------------------

    /** Reads a JKS file (magic FEEDFEED). Returns { version, entries, digestBytes, notes }. Throws Error with a plain sentence. */
    function jks(bytes) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const fail = () => new Error('The key store is damaged or cut short.');
        let pos = 0;
        const u32 = () => { if (pos + 4 > bytes.length) throw fail(); const v = view.getUint32(pos); pos += 4; return v; };
        const u16 = () => { if (pos + 2 > bytes.length) throw fail(); const v = view.getUint16(pos); pos += 2; return v; };
        const stamp = () => {
            if (pos + 8 > bytes.length) throw fail();
            const ms = Number(view.getBigUint64(pos));
            pos += 8;
            const date = new Date(ms);
            return Number.isNaN(date.getTime()) ? '' : date.toISOString();
        };
        const utf = () => {
            const n = u16();
            if (pos + n > bytes.length) throw fail();
            const text = new TextDecoder('utf-8').decode(bytes.subarray(pos, pos + n));
            pos += n;
            // eslint-disable-next-line no-control-regex
            return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, '�').slice(0, 256);
        };
        const blob = () => {
            const n = u32();
            if (n > bytes.length - pos) throw fail();
            const slice = bytes.subarray(pos, pos + n);
            pos += n;
            return slice;
        };
        if (u32() !== 0xfeedfeed) throw new Error('This is not a Java key store.');
        const version = u32();
        if (version !== 1 && version !== 2) throw new Error('This Java key store version is not supported.');
        const count = u32();
        if (count > 5000) throw new Error('The key store claims too many entries.');
        const entries = [];
        const readCert = () => {
            const type = version === 2 ? utf() : 'X.509';
            const der = blob();
            let certificate = null;
            let error = '';
            if (type === 'X.509') {
                try { certificate = X.certificate(der); } catch (e) { error = e instanceof Error ? e.message : 'Not decoded'; }
            } else {
                error = 'Certificate type ' + type + ' not decoded';
            }
            return { certificate, error };
        };
        for (let i = 0; i < count; i++) {
            const tag = u32();
            const alias = utf();
            const created = stamp();
            if (tag === 1) {
                const key = blob();
                const chainLength = u32();
                if (chainLength > 200) throw new Error('A certificate chain is too long.');
                const chain = [];
                for (let k = 0; k < chainLength; k++) chain.push(readCert());
                entries.push({ kind: 'private key', alias, created, protectedKeyBytes: key.length, chain });
            } else if (tag === 2) {
                entries.push({ kind: 'trusted certificate', alias, created, chain: [readCert()] });
            } else {
                throw new Error('An entry has an unknown type.');
            }
        }
        return { version, entries, digestBytes: bytes.length - pos, notes: [] };
    }

    return { isPkcs12, pkcs12, jks };
});
