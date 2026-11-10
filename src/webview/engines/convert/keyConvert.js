/* Certificate and public key conversion: PEM to DER, DER to PEM, and the certificate details as JSON or text. Pure logic, no DOM,
 * no network. Private key material is never converted or exported: a file that holds a private key (any PEM block with PRIVATE in
 * its label, an OpenSSH or PGP private key, or a DER private key) is refused whole with a plain message, even if it also holds a
 * certificate. The details export reuses the certificate viewer's own model (UVKeysAnalyze), which carries no key material.
 *
 * Classic script (window.UVKeyConvert) and CommonJS for the Node tests. Needs UVKeysAsn1, UVKeysPem, UVKeysX509 and UVKeysAnalyze. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../crypto/asn1.js'), require('../crypto/pem.js'), require('../crypto/x509.js'), require('../crypto/analyze.js'));
    else root.UVKeyConvert = factory(root.UVKeysAsn1, root.UVKeysPem, root.UVKeysX509, root.UVKeysAnalyze);
})(typeof self !== 'undefined' ? self : this, function (Asn1, Pem, X509, Analyze) {
    'use strict';

    const MAX_BYTES = 8 * 1024 * 1024;
    const SOURCES = Object.freeze(['pem', 'crt', 'cer', 'der', 'pub', 'csr']);
    const ALLOWED_LABELS = Object.freeze({ CERTIFICATE: 'CERTIFICATE', 'X509 CERTIFICATE': 'CERTIFICATE', 'PUBLIC KEY': 'PUBLIC KEY', 'CERTIFICATE REQUEST': 'CERTIFICATE REQUEST', 'NEW CERTIFICATE REQUEST': 'CERTIFICATE REQUEST' });
    const PRIVATE_MESSAGE = 'This file holds a private key. FileGrix never converts or exports private keys. Convert the certificate or public key file on its own.';

    class KeyConvertError extends Error { constructor(code, message) { super(message); this.name = 'KeyConvertError'; this.code = code; } }
    const fail = (message, code) => { throw new KeyConvertError(code || 'invalid', message); };

    const OUTPUT = Object.freeze({
        der: { label: 'DER (.der)', ext: 'der' },
        pem: { label: 'PEM (.pem)', ext: 'pem' },
        'details-json': { label: 'Certificate details as JSON (.json)', ext: 'json' },
        'details-text': { label: 'Certificate details as text (.txt)', ext: 'txt' },
    });

    /** The conversions offered for a file extension, as [{ format, label, ext }]. */
    function targetsFor(ext) {
        const from = String(ext || '').toLowerCase();
        if (!SOURCES.includes(from)) return [];
        const keys = from === 'pem' ? ['der'] : from === 'der' ? ['pem'] : ['der', 'pem'];
        return keys.concat(['details-json', 'details-text']).map((k) => ({ format: k, label: OUTPUT[k].label, ext: OUTPUT[k].ext }));
    }

    function isPemText(bytes) { return Pem.looksLikeText(bytes) && /-----BEGIN [A-Z0-9 ]+-----/.test(Pem.bytesToText(bytes.subarray(0, Math.min(bytes.length, 65536)))); }

    function holdsPrivateKey(bytes) {
        if (isPemText(bytes)) {
            const parsed = Pem.parse(new TextDecoder('utf-8').decode(bytes));
            return parsed.blocks.some((b) => /PRIVATE/i.test(b.label));
        }
        if (bytes[0] !== 0x30) return false;
        try { X509.privateKey(bytes); return true; } catch { return false; }
    }

    function base64(bytes) {
        let s = '';
        for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        return btoa(s);
    }

    function armour(label, der) {
        const b64 = base64(der);
        const lines = [];
        for (let i = 0; i < b64.length; i += 64) lines.push(b64.slice(i, i + 64));
        return '-----BEGIN ' + label + '-----\n' + lines.join('\n') + '\n-----END ' + label + '-----\n';
    }

    function pemToDer(bytes) {
        if (!isPemText(bytes)) fail('This file is not PEM text, so there is nothing to convert to DER.');
        const text = new TextDecoder('utf-8').decode(bytes);
        const parsed = Pem.parse(text);
        if (parsed.truncated) fail('The file has too many blocks to convert.', 'too-large');
        const bad = parsed.blocks.filter((b) => !(b.label in ALLOWED_LABELS));
        if (bad.length) fail('This file holds a "' + bad[0].label.slice(0, 40) + '" block. Only certificates, certificate requests and public keys can be converted.', 'unsupported');
        if (parsed.blocks.length !== 1) fail('This file holds ' + parsed.blocks.length + ' blocks. DER holds one object, so split the file first.', 'shape');
        const block = parsed.blocks[0];
        if (block.error) fail('The PEM block is damaged: ' + block.error);
        if (block.bytes.length === 0 || block.bytes[0] !== 0x30) fail('The PEM block does not hold DER data.');
        const warnings = [];
        if (text.replace(/-----BEGIN [\s\S]*?-----END [A-Z0-9 ]+-----/g, '').trim() !== '' || Object.keys(block.headers).length) warnings.push('Text outside the BEGIN and END lines, and any PEM headers, are dropped. DER has no place for them.');
        return { data: block.bytes, ext: 'der', warnings };
    }

    /** The PEM label of DER data that is a certificate, a certificate request or a public key; fails for anything else. */
    function derLabel(bytes) {
        if (bytes[0] !== 0x30) fail('This file is not DER data.');
        const attempts = [['CERTIFICATE', () => X509.certificate(bytes)], ['CERTIFICATE REQUEST', () => X509.certificateRequest(bytes)], ['PUBLIC KEY', () => X509.publicKey(Asn1.parse(bytes).node)]];
        for (const [label, read] of attempts) {
            try { read(); return label; } catch { /* the next shape is tried */ }
        }
        return fail('The DER data is not a certificate, a certificate request or a public key.', 'unsupported');
    }

    function derToPem(bytes) {
        if (isPemText(bytes)) fail('This file is already PEM text.');
        return { data: new TextEncoder().encode(armour(derLabel(bytes), bytes)), ext: 'pem', warnings: [] };
    }

    async function details(bytes, asJson) {
        if (isPemText(bytes)) {
            const blocks = Pem.parse(new TextDecoder('utf-8').decode(bytes)).blocks;
            const bad = blocks.find((b) => !(b.label in ALLOWED_LABELS));
            if (bad) fail('This file holds a "' + bad.label.slice(0, 40) + '" block. Details are exported for certificates, certificate requests and public keys only.', 'unsupported');
        } else derLabel(bytes);
        const model = await Analyze.analyze(bytes, {});
        const items = model.items.map((i) => ({ heading: i.heading, status: i.status ? i.status.text : null, details: i.rows.map((r) => ({ name: r.k, value: r.v })), notes: i.notes || [] }));
        const warnings = ['The details are written as of today, so words such as "Expires soon" or "Expired" depend on the date of conversion.', 'Only the described fields are exported, not the certificate itself.'];
        if (asJson) return { data: new TextEncoder().encode(JSON.stringify({ title: model.title, items, notes: model.notes || [] }, null, 2) + '\n'), ext: 'json', warnings };
        const lines = [model.title, ''];
        for (const i of items) {
            lines.push(i.heading);
            if (i.status) lines.push('  Status: ' + i.status);
            for (const d of i.details) lines.push('  ' + d.name + ': ' + d.value);
            for (const n of i.notes) lines.push('  Note: ' + n);
            lines.push('');
        }
        return { data: new TextEncoder().encode(lines.join('\n')), ext: 'txt', warnings };
    }

    /** Converts file bytes. Returns a promise of { ok: true, data, ext, warnings } or { ok: false, error: { code, message } }. Never rejects. */
    async function convert(ext, target, bytes) {
        try {
            const from = String(ext || '').toLowerCase();
            if (!SOURCES.includes(from)) fail('Files of this type cannot be converted here.', 'unsupported');
            if (!targetsFor(from).some((t) => t.format === target)) fail('Choose a different target format.', 'unsupported');
            if (!(bytes instanceof Uint8Array) || bytes.length === 0) fail('The file is empty.');
            if (bytes.length > MAX_BYTES) fail('The file is larger than the conversion limit.', 'too-large');
            if (holdsPrivateKey(bytes)) fail(PRIVATE_MESSAGE, 'private-key');
            const result = target === 'der' ? pemToDer(bytes) : target === 'pem' ? derToPem(bytes) : await details(bytes, target === 'details-json');
            return Object.assign({ ok: true }, result);
        } catch (e) {
            if (e instanceof KeyConvertError) return { ok: false, error: { code: e.code, message: e.message } };
            return { ok: false, error: { code: 'internal', message: 'The conversion failed unexpectedly.' } };
        }
    }

    return { SOURCES, targetsFor, convert, holdsPrivateKey };
});
