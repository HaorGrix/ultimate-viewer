/* Certificates and keys: turns a file into a plain display model. It recognises the content (never trusting the extension
 * alone), runs the matching reader and returns { title, items, notes } where each item is { heading, status, rows, lines, notes }.
 * Nothing here touches the page, the network or a private key: private keys are reduced to algorithm and size before they
 * reach the model, and secret key text is never copied. Fingerprints use the WebCrypto digest passed in.
 * Loaded as a classic script (window.UVKeysAnalyze) and in Node tests through module.exports. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./asn1.js'), require('./oids.js'), require('./pem.js'), require('./x509.js'), require('./keystores.js'), require('./pgp.js'), require('./sops.js'), require('./keyText.js'));
    } else {
        root.UVKeysAnalyze = factory(root.UVKeysAsn1, root.UVKeysOids, root.UVKeysPem, root.UVKeysX509, root.UVKeysStores, root.UVKeysPgp, root.UVKeysSops, root.UVKeysText);
    }
})(typeof self !== 'undefined' ? self : this, function (A, O, Pem, X, Stores, Pgp, Sops, Text) {
    'use strict';

    const MAX_BYTES = 16 * 1024 * 1024;
    const DAY = 86400000;
    const SOON_DAYS = 30;

    const row = (k, v, mono) => ({ k, v: String(v), mono: mono === true });
    const colonHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(':').toUpperCase();

    function webDigest() {
        const subtle = typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle;
        if (!subtle) return null;
        return async (algorithm, bytes) => new Uint8Array(await subtle.digest(algorithm, bytes));
    }

    async function fingerprints(digest, bytes, labels) {
        if (!digest) return [row('Fingerprints', 'not available (the page cannot compute hashes here)')];
        const rows = [];
        for (const [algorithm, label] of labels) rows.push(row(label, colonHex(await digest(algorithm, bytes)), true));
        return rows;
    }

    function keyText(pk) {
        const parts = [pk.algorithm];
        if (pk.curve) parts.push(pk.curve);
        else if (pk.bits) parts.push(pk.bits + ' bits');
        if (pk.curve && pk.bits) parts.push(pk.bits + ' bits');
        return parts.join(', ');
    }

    function validity(cert, now) {
        const from = Date.parse(cert.notBefore);
        const to = Date.parse(cert.notAfter);
        const days = Math.floor((to - now) / DAY);
        if (now < from) return { tone: 'warn', text: 'Not valid yet (starts ' + cert.notBefore.slice(0, 10) + ')' };
        if (now > to) return { tone: 'bad', text: 'Expired ' + Math.max(1, -days) + (Math.max(1, -days) === 1 ? ' day' : ' days') + ' ago (' + cert.notAfter.slice(0, 10) + ')' };
        if (days <= SOON_DAYS) return { tone: 'warn', text: 'Expires soon: ' + (days === 0 ? 'today' : 'in ' + days + (days === 1 ? ' day' : ' days')) + ' (' + cert.notAfter.slice(0, 10) + ')' };
        return { tone: 'ok', text: 'Valid, expires in ' + days + ' days (' + cert.notAfter.slice(0, 10) + ')' };
    }

    function extensionRows(extensions) {
        const rows = [];
        const other = [];
        for (const ext of extensions) {
            const v = ext.value;
            const tag = ext.critical ? ' (critical)' : '';
            if (ext.oid === '2.5.29.15' && v) rows.push(row('Key usage' + tag, v.usages.join(', ') || 'none set'));
            else if (ext.oid === '2.5.29.37' && v) rows.push(row('Extended key usage' + tag, v.purposes.join(', ')));
            else if (ext.oid === '2.5.29.19' && v) rows.push(row('Basic constraints' + tag, (v.ca ? 'CA: yes' : 'CA: no') + (v.pathLength !== null ? ', path length ' + v.pathLength : '')));
            else if ((ext.oid === '2.5.29.17' || ext.oid === '2.5.29.18') && v) {
                const label = ext.oid === '2.5.29.17' ? 'Subject alternative names' : 'Issuer alternative names';
                if (v.names.length === 0) rows.push(row(label + tag, 'none'));
                v.names.forEach((n, i) => rows.push(row(i === 0 ? label + tag : '', n.type + ': ' + n.value)));
            } else if (ext.oid === '2.5.29.14' && v) rows.push(row('Subject key identifier', v.keyId, true));
            else if (ext.oid === '2.5.29.35' && v) rows.push(row('Authority key identifier', v.keyId, true));
            else if (ext.oid === '1.3.6.1.5.5.7.1.1' && v) v.access.forEach((a, i) => rows.push(row(i === 0 ? 'Authority information access (text only, not contacted)' : '', a.method + ': ' + (a.location || '(none)'))));
            else if (ext.oid === '2.5.29.31' && v) v.uris.forEach((u, i) => rows.push(row(i === 0 ? 'CRL distribution points (text only, not contacted)' : '', u)));
            else other.push(ext.name + tag);
        }
        if (other.length) rows.push(row('Other extensions (not decoded)', other.join(', ')));
        return rows;
    }

    function certWarnings(cert) {
        const notes = [];
        if (/md5|sha1/i.test(cert.signatureAlgorithm)) notes.push('The signature uses a weak hash (' + cert.signatureAlgorithm + ').');
        if (cert.publicKey.algorithm === 'RSA' && cert.publicKey.bits > 0 && cert.publicKey.bits < 2048) notes.push('The RSA key is shorter than 2048 bits.');
        return notes;
    }

    async function certificateItem(cert, ctx, heading) {
        const status = validity(cert, ctx.now);
        const rows = [
            row('Subject', cert.subject || '(empty)'), row('Issuer', cert.issuer || '(empty)'),
            row('Self-signed', cert.selfSigned ? 'yes (subject and issuer are the same)' : 'no'),
            row('Version', 'v' + cert.version), row('Serial number', cert.serialHex, true),
            row('Valid from', cert.notBefore), row('Valid until', cert.notAfter),
            row('Public key', keyText(cert.publicKey)), row('Signature algorithm', cert.signatureAlgorithm),
        ].concat(extensionRows(cert.extensions), await fingerprints(ctx.digest, cert.der, [['SHA-1', 'SHA-1 fingerprint'], ['SHA-256', 'SHA-256 fingerprint']]));
        return { heading, status, rows, lines: [], notes: certWarnings(cert) };
    }

    async function csrItem(csr, ctx, heading) {
        const rows = [
            row('Subject', csr.subject || '(empty)'), row('Version', 'v' + csr.version), row('Public key', keyText(csr.publicKey)),
            row('Signature algorithm', csr.signatureAlgorithm),
        ];
        if (csr.hasChallengePassword) rows.push(row('Challenge password', 'present (not shown)'));
        rows.push(...extensionRows(csr.extensions));
        rows.push(...await fingerprints(ctx.digest, csr.publicKey.der, [['SHA-256', 'Public key SHA-256']]));
        return { heading, status: null, rows, lines: [], notes: /md5|sha1/i.test(csr.signatureAlgorithm) ? ['The request is signed with a weak hash (' + csr.signatureAlgorithm + ').'] : [] };
    }

    async function publicKeyItem(pk, ctx, heading) {
        const rows = [row('Algorithm', pk.algorithm), row('Size', pk.curve ? pk.curve + (pk.bits ? ', ' + pk.bits + ' bits' : '') : pk.bits ? pk.bits + ' bits' : 'not determined')];
        if (pk.exponent) rows.push(row('Public exponent', pk.exponent));
        rows.push(...await fingerprints(ctx.digest, pk.der, [['SHA-256', 'SHA-256 fingerprint (of the key info)'], ['SHA-1', 'SHA-1 fingerprint (of the key info)']]));
        return { heading, status: null, rows, lines: [], notes: [] };
    }

    function privateKeyItem(key, heading) {
        const rows = [row('Private key', 'private key present (not shown)'), row('Algorithm', key.algorithm || 'not known while the key is encrypted')];
        if (key.encrypted) {
            if (key.encryption) rows.push(row('Encryption', key.encryption));
            rows.push(row('Protection', 'encrypted with a password'));
        } else {
            rows.push(row('Size', key.curve ? key.curve + (key.bits ? ', ' + key.bits + ' bits' : '') : key.bits ? key.bits + ' bits' : 'not determined'));
            rows.push(row('Protection', 'not password protected'));
        }
        key.detail.forEach((d) => rows.push(row('', d)));
        return { heading, status: key.encrypted ? { tone: 'info', text: 'Encrypted private key' } : { tone: 'warn', text: 'Unprotected private key: keep this file secret' }, rows, lines: [], notes: [] };
    }

    function rsaPublicKcs1(der) {
        const root = A.parse(der).node;
        if (!A.isSequence(root) || root.children.length !== 2) throw new A.Asn1Error('This is not an RSA public key.');
        return { algorithm: 'RSA', oid: '1.2.840.113549.1.1.1', bits: A.bitLength(A.integerBytes(root.children[0])), curve: '', exponent: A.integerNumber(root.children[1]), der };
    }

    async function pgpItems(bytes, ctx, heading) {
        const result = await Pgp.summarize(bytes, ctx.digest);
        const rows = [row('Packets', result.lines.length + (result.truncated ? '+' : ''))];
        const items = [];
        result.userIds.forEach((u, i) => rows.push(row(i === 0 ? 'User IDs' : '', u)));
        result.keys.forEach((k) => {
            rows.push(row(k.label, [k.algorithm, k.bits ? k.bits + ' bits' : '', k.curve, k.created ? 'created ' + k.created : ''].filter(Boolean).join(', ')));
            if (k.fingerprint) rows.push(row('Fingerprint', k.fingerprint, true));
            if (k.protectedSecret !== null) rows.push(row('Secret part', 'private key present (not shown)' + (k.protectedSecret ? ', password protected' : ', NOT password protected')));
        });
        items.push({ heading, status: result.error ? { tone: 'warn', text: result.error } : null, rows, lines: [], notes: [] });
        items.push({ heading: 'OpenPGP packets', status: null, rows: [], lines: result.lines.map((l) => l.label + (l.detail ? ': ' + l.detail : '') + ' (' + l.size + ' bytes)'), notes: result.truncated ? ['Only the first packets are listed.'] : [] });
        return items;
    }

    function ageItems(header) {
        const rows = [row('Format', header.version), row('Recipients', header.stanzas.length), row('Header authentication', header.macPresent ? 'present (not verified)' : 'missing'), row('Encrypted payload', header.payloadBytes + ' bytes')];
        const lines = header.stanzas.map((s) => s.type + (s.args.length ? ' ' + s.args.join(' ') : ''));
        const notes = Array.from(new Set(header.stanzas.map((s) => s.note)));
        return [{ heading: 'age encrypted file', status: { tone: 'info', text: 'Encrypted: the payload is not read' }, rows, lines: [], notes }, { heading: 'Recipient stanzas', status: null, rows: [], lines, notes: [] }];
    }

    function sopsItems(s) {
        const rows = [row('Format', s.format), row('SOPS version', s.version || 'not stated'), row('Last modified', s.lastModified || 'not stated'), row('MAC', s.macPresent ? 'present (encrypted, not shown)' : 'missing'),
            row('Encrypted values', s.encryptedValues), row('Values not encrypted', s.plainValues)];
        s.rules.forEach(([k, v]) => rows.push(row(k, v)));
        const lines = s.recipients.map((r) => r.kind + ': ' + (Object.entries(r.fields).map(([k, v]) => k + '=' + v).join(', ') || '(no details)') + (r.hasDataKey ? ' (encrypted data key present)' : ''));
        const notes = ['This viewer never decrypts. Only the metadata is shown.'].concat(s.notes);
        if (s.plainValues > 0) notes.push(s.plainValues + ' value' + (s.plainValues === 1 ? ' is' : 's are') + ' stored in clear text (for example by an unencrypted suffix or regex).');
        const items = [{ heading: 'SOPS encrypted file', status: { tone: 'info', text: 'Encrypted: not decrypted here' }, rows, lines: [], notes }];
        items.push({ heading: 'Who can decrypt (' + s.recipients.length + ')', status: null, rows: [], lines, notes: [] });
        if (s.topKeys.length) items.push({ heading: 'Top-level keys (' + s.topKeys.length + ')', status: null, rows: [], lines: s.topKeys, notes: ['Key names are stored in clear text by SOPS.'] });
        return items;
    }

    function jwtItems(j, now) {
        const claimRows = [];
        const times = new Set(['exp', 'nbf', 'iat', 'auth_time']);
        for (const key of Object.keys(j.claims).slice(0, 100)) {
            const value = j.claims[key];
            let shown = typeof value === 'string' ? value : JSON.stringify(value);
            if (shown === undefined) shown = '';
            if (times.has(key) && typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < 8.64e12) shown = value + ' (' + new Date(value * 1000).toISOString() + ')';
            claimRows.push(row(key, shown.slice(0, 500)));
        }
        const exp = typeof j.claims.exp === 'number' ? j.claims.exp * 1000 : null;
        const nbf = typeof j.claims.nbf === 'number' ? j.claims.nbf * 1000 : null;
        let status = { tone: 'info', text: 'Decoded for reading; the signature is not verified' };
        if (exp !== null && now > exp) status = { tone: 'bad', text: 'Expired (exp ' + new Date(exp).toISOString().slice(0, 19) + 'Z). The signature is not verified.' };
        else if (nbf !== null && now < nbf) status = { tone: 'warn', text: 'Not valid yet (nbf). The signature is not verified.' };
        const headerRows = Object.keys(j.header).slice(0, 30).map((k) => row(k, typeof j.header[k] === 'string' ? j.header[k] : JSON.stringify(j.header[k])));
        return [
            { heading: 'JSON Web Token', status, rows: [row('Algorithm', j.header.alg === undefined ? 'not stated' : String(j.header.alg)), row('Signature', j.signatureBytes + ' bytes (not verified)')], lines: [], notes: j.warnings },
            { heading: 'Header', status: null, rows: headerRows, lines: [], notes: [] },
            { heading: 'Claims', status: null, rows: claimRows, lines: [], notes: ['A token is a credential. Do not share it.'] },
        ];
    }

    async function sshItems(keys, ctx) {
        const items = [];
        for (const k of keys.slice(0, 200)) {
            const rows = [row('Type', k.type), row('Size', k.bits ? k.bits + ' bits' : 'not determined')];
            if (k.comment) rows.push(row('Comment', k.comment));
            if (ctx.digest) {
                const sha = await ctx.digest('SHA-256', k.blob);
                let bin = '';
                sha.forEach((b) => { bin += String.fromCharCode(b); });
                rows.push(row('SHA-256 fingerprint', 'SHA256:' + btoa(bin).replace(/=+$/, ''), true));
            }
            items.push({ heading: 'SSH public key', status: null, rows, lines: [], notes: [] });
        }
        return items;
    }

    function blockStatus(block) {
        if (block.error) return block.error;
        if (block.checksum === 'bad') return 'checksum does not match';
        return block.encrypted ? 'encrypted' : 'ok';
    }

    async function blockItems(block, ctx, index) {
        const heading = block.label + (index > 0 ? ' (block ' + (index + 1) + ')' : '');
        if (block.error) return [{ heading, status: { tone: 'bad', text: block.error }, rows: [], lines: [], notes: [] }];
        const L = block.label;
        const der = block.bytes;
        try {
            if (/^(X509 |TRUSTED )?CERTIFICATE$/.test(L)) return [await certificateItem(X.certificate(der), ctx, heading)];
            if (/CERTIFICATE REQUEST$/.test(L)) return [await csrItem(X.certificateRequest(der), ctx, heading)];
            if (L === 'PUBLIC KEY') return [await publicKeyItem(X.publicKey(A.parse(der).node), ctx, heading)];
            if (L === 'RSA PUBLIC KEY') return [await publicKeyItem(rsaPublicKcs1(der), ctx, heading)];
            if (L === 'OPENSSH PRIVATE KEY') {
                const k = Text.opensshPrivateKey(der);
                return [privateKeyItem({ encrypted: k.encrypted, algorithm: k.type, bits: k.bits, curve: '', encryption: k.encrypted ? k.cipher + ' (key derivation ' + k.kdf + ')' : '', detail: [] }, heading)];
            }
            if (/PRIVATE KEY$/.test(L)) {
                if (block.encrypted) return [privateKeyItem({ encrypted: true, algorithm: L.replace(' PRIVATE KEY', ''), encryption: block.headers['DEK-Info'] ? block.headers['DEK-Info'].split(',')[0] : '', bits: 0, curve: '', detail: [] }, heading)];
                return [privateKeyItem(X.privateKey(der), heading)];
            }
            if (L === 'PKCS7' || L === 'CMS') {
                const certs = X.pkcs7Certificates(der);
                const out = [{ heading, status: null, rows: [row('Certificates', certs.length)], lines: [], notes: [] }];
                for (let i = 0; i < certs.length; i++) out.push(await certificateItem(X.certificate(certs[i]), ctx, 'Certificate ' + (i + 1) + ' of ' + certs.length));
                return out;
            }
            if (L === 'X509 CRL') return [{ heading, status: { tone: 'info', text: 'Certificate revocation list: ' + der.length + ' bytes, not decoded' }, rows: [], lines: [], notes: [] }];
            if (L.startsWith('PGP ')) {
                if (L === 'PGP SIGNED MESSAGE') return [];
                return await pgpItems(der, ctx, heading);
            }
            if (L === 'AGE ENCRYPTED FILE') return ageItems(Text.ageHeader(der));
        } catch (error) {
            return [{ heading, status: { tone: 'bad', text: 'Could not be read: ' + (error instanceof Error ? error.message : 'damaged') }, rows: [], lines: [], notes: [] }];
        }
        return [{ heading, status: { tone: 'info', text: der.length + ' bytes, not decoded' }, rows: [], lines: [], notes: [] }];
    }

    async function pemModel(parsed, ctx) {
        const items = [{
            heading: 'PEM blocks (' + parsed.blocks.length + ')', status: null, rows: [],
            lines: parsed.blocks.map((b, i) => (i + 1) + '. ' + b.label + ', ' + b.bytes.length + ' bytes, ' + blockStatus(b)),
            notes: parsed.truncated ? ['Only the first blocks were read.'] : [],
        }];
        for (let i = 0; i < parsed.blocks.length; i++) items.push(...await blockItems(parsed.blocks[i], ctx, i));
        const labels = new Set(parsed.blocks.map((b) => b.label));
        const kind = labels.size === 1 ? Array.from(labels)[0] : 'PEM file';
        const title = /CERTIFICATE$/.test(kind) ? (parsed.blocks.length > 1 ? 'Certificate chain' : 'Certificate') : /PRIVATE KEY$/.test(kind) ? 'Private key' : /PUBLIC KEY$/.test(kind) ? 'Public key'
            : /CERTIFICATE REQUEST$/.test(kind) ? 'Certificate request' : /^PGP /.test(kind) ? 'OpenPGP ' + kind.slice(4).toLowerCase() : kind === 'AGE ENCRYPTED FILE' ? 'age encrypted file' : kind.charAt(0) + kind.slice(1).toLowerCase();
        return { title, items, notes: [] };
    }

    // ---- binary containers ------------------------------------------------

    async function derModel(bytes, ctx) {
        const attempts = [
            ['Certificate', async () => [await certificateItem(X.certificate(bytes), ctx, 'Certificate')]],
            ['Certificate request', async () => [await csrItem(X.certificateRequest(bytes), ctx, 'Certificate request')]],
            ['Public key', async () => [await publicKeyItem(X.publicKey(A.parse(bytes).node), ctx, 'Public key')]],
            ['Private key', async () => [privateKeyItem(X.privateKey(bytes), 'Private key')]],
        ];
        for (const [title, run] of attempts) {
            try { return { title, items: await run(), notes: [] }; } catch { /* not this type */ }
        }
        try {
            const certs = X.pkcs7Certificates(bytes);
            const items = [{ heading: 'PKCS#7 bundle', status: null, rows: [row('Certificates', certs.length)], lines: [], notes: [] }];
            for (let i = 0; i < certs.length; i++) items.push(await certificateItem(X.certificate(certs[i]), ctx, 'Certificate ' + (i + 1) + ' of ' + certs.length));
            return { title: 'Certificate bundle', items, notes: [] };
        } catch { /* not PKCS#7 */ }
        return outline(bytes);
    }

    /** The first levels of an unknown ASN.1 structure, so a file that is none of the known types is still readable. */
    function outline(bytes) {
        const parsed = A.parse(bytes);
        const lines = [];
        const names = { 2: 'INTEGER', 3: 'BIT STRING', 4: 'OCTET STRING', 5: 'NULL', 6: 'OBJECT IDENTIFIER', 12: 'UTF8String', 16: 'SEQUENCE', 17: 'SET', 19: 'PrintableString', 22: 'IA5String', 23: 'UTCTime', 24: 'GeneralizedTime' };
        const walk = (node, depth) => {
            if (lines.length >= 150 || depth > 6) return;
            const tag = node.cls === 0 ? (names[node.tag] || 'tag ' + node.tag) : (node.cls === 2 ? '[' + node.tag + ']' : 'tag ' + node.tag);
            let value = '';
            if (node.cls === 0 && node.tag === 6) { try { const id = A.oid(node); value = ' ' + (O.name(id) === id ? id : O.name(id) + ' (' + id + ')'); } catch { value = ''; } }
            lines.push('  '.repeat(depth) + tag + (node.children ? ' (' + node.children.length + ')' : ' (' + (node.end - node.start) + ' bytes)') + value);
            if (node.children) node.children.slice(0, 40).forEach((c) => walk(c, depth + 1));
        };
        walk(parsed.node, 0);
        return { title: 'ASN.1 data', items: [{ heading: 'ASN.1 structure', status: { tone: 'info', text: 'Not a known certificate or key type; the outline is shown' }, rows: [], lines, notes: [] }], notes: [] };
    }

    function p12Model(bytes) {
        const p = Stores.pkcs12(bytes);
        const rows = [row('PKCS#12 version', p.version), row('Integrity check (MAC)', p.mac ? p.mac.algorithm + ', ' + p.mac.iterations + ' iterations (not verified)' : 'none'), row('Containers', p.containers.length)];
        const encrypted = p.containers.filter((c) => c.encrypted);
        const items = [{
            heading: 'PKCS#12 key store',
            status: encrypted.length ? { tone: 'info', text: 'Parts of this file are encrypted with a password. This viewer does not decrypt them, so only the structure is shown.' } : null,
            rows, lines: [], notes: p.notes,
        }];
        return { p, items };
    }

    async function p12Items(bytes, ctx) {
        const { p, items } = p12Model(bytes);
        for (let i = 0; i < p.containers.length; i++) {
            const c = p.containers[i];
            const heading = 'Container ' + (i + 1) + (c.encrypted ? ' (encrypted)' : '');
            if (c.encrypted) {
                items.push({ heading, status: { tone: 'info', text: 'Encrypted, not decoded (password needed)' }, rows: [row('Encryption', c.encryption.algorithm)].concat(c.encryption.lines.map((l) => row('', l))), lines: [], notes: ['Certificates and keys inside are not listed.'] });
                continue;
            }
            items.push({ heading, status: c.error ? { tone: 'warn', text: c.error } : null, rows: [row('Entries', c.bags.length)], lines: [], notes: [] });
            for (const b of c.bags) {
                const name = b.friendlyName ? ' "' + b.friendlyName + '"' : '';
                if (b.certificate) items.push(await certificateItem(b.certificate, ctx, 'Certificate' + name));
                else if (b.key) items.push(privateKeyItem(b.key, 'Private key' + name));
                else items.push({ heading: b.type + name, status: b.error ? { tone: 'warn', text: b.error } : { tone: 'info', text: b.type === 'pkcs8ShroudedKeyBag' ? 'Encrypted private key (not shown)' : 'Not decoded' }, rows: b.localKeyId ? [row('Local key ID', b.localKeyId, true)] : [], lines: [], notes: [] });
            }
        }
        return { title: 'PKCS#12 key store', items, notes: [] };
    }

    async function jksModel(bytes, ctx) {
        const j = Stores.jks(bytes);
        const items = [{
            heading: 'Java key store', status: { tone: 'info', text: 'Keys are encrypted by the store; they are never shown. The integrity digest needs the password and is not checked.' },
            rows: [row('Version', j.version), row('Entries', j.entries.length)], lines: j.entries.map((e, i) => (i + 1) + '. ' + e.kind + ': ' + e.alias + ' (' + (e.created ? e.created.slice(0, 10) : 'date unknown') + ')'), notes: [],
        }];
        for (const e of j.entries) {
            if (e.kind === 'private key') items.push({ heading: 'Private key "' + e.alias + '"', status: { tone: 'info', text: 'Encrypted private key (not shown)' }, rows: [row('Protected key size', e.protectedKeyBytes + ' bytes'), row('Certificate chain', e.chain.length + ' certificate' + (e.chain.length === 1 ? '' : 's'))], lines: [], notes: [] });
            for (let i = 0; i < e.chain.length; i++) {
                const c = e.chain[i];
                const heading = (e.kind === 'private key' ? 'Chain ' + (i + 1) + ' of "' : 'Trusted certificate "') + e.alias + '"';
                if (c.certificate) items.push(await certificateItem(c.certificate, ctx, heading));
                else items.push({ heading, status: { tone: 'warn', text: c.error || 'Not decoded' }, rows: [], lines: [], notes: [] });
            }
        }
        return { title: 'Java key store', items, notes: [] };
    }

    // ---- entry point ------------------------------------------------------------

    function failure(message, title) {
        return { title: title || 'Certificates and keys', items: [], notes: [], error: message };
    }

    /**
     * @param {Uint8Array} bytes the file
     * @param {{ now?: number, digest?: Function|null }} [options] now: milliseconds since 1970 (default: the clock); digest(algorithm, bytes): Promise of hash bytes
     * @returns {Promise<{ title: string, items: object[], notes: string[], error?: string }>}
     */
    async function analyze(bytes, options) {
        const ctx = { now: options && typeof options.now === 'number' ? options.now : Date.now(), digest: options && options.digest !== undefined ? options.digest : webDigest() };
        if (!(bytes instanceof Uint8Array) || bytes.length === 0) return failure('The file is empty.');
        if (bytes.length > MAX_BYTES) return failure('The file is larger than ' + MAX_BYTES / 1024 / 1024 + ' MB and is not read.');
        try {
            const head = Pem.bytesToText(bytes.subarray(0, 24));
            if (bytes.length > 4 && bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfe && bytes[3] === 0xed) return await jksModel(bytes, ctx);
            if (bytes.length > 4 && bytes[0] === 0xce && bytes[1] === 0xce && bytes[2] === 0xce && bytes[3] === 0xce) {
                return { title: 'Java key store (JCEKS)', items: [{ heading: 'JCEKS key store', status: { tone: 'info', text: 'This type is recognised but not decoded.' }, rows: [row('Size', bytes.length + ' bytes')], lines: [], notes: ['The store holds secret keys. Open it with keytool.'] }], notes: [] };
            }
            if (head.startsWith('age-encryption.org/v1')) return { title: 'age encrypted file', items: ageItems(Text.ageHeader(bytes)), notes: [] };
            if (Pem.looksLikeText(bytes)) {
                const text = new TextDecoder('utf-8').decode(bytes.length > 8 * 1024 * 1024 ? bytes.subarray(0, 8 * 1024 * 1024) : bytes);
                if (Sops.looksLikeSops(text)) return { title: 'SOPS encrypted file', items: sopsItems(Sops.read(text)), notes: [] };
                const parsed = Pem.parse(text);
                if (parsed.blocks.length > 0) {
                    const model = await pemModel(parsed, ctx);
                    const keys = Text.ageKeyFile(text);
                    if (keys.secretKeys > 0) model.items.push(ageKeyItem(keys));
                    return model;
                }
                if (Text.looksLikeJwt(text)) return { title: 'JSON Web Token', items: jwtItems(Text.jwt(text), ctx.now), notes: [] };
                const ssh = Text.sshPublicKeys(text);
                if (ssh.length > 0) return { title: 'SSH public key', items: await sshItems(ssh, ctx), notes: [] };
                const keys = Text.ageKeyFile(text);
                if (keys.secretKeys > 0 || keys.publicKeys.length > 0) return { title: 'age key file', items: [ageKeyItem(keys)], notes: [] };
                return failure('This text file does not hold a certificate, key, token or encrypted-file header this viewer knows.');
            }
            if (bytes[0] === 0x30) {
                if (Stores.isPkcs12(bytes)) return await p12Items(bytes, ctx);
                return await derModel(bytes, ctx);
            }
            if (bytes[0] & 0x80) {
                const items = await pgpItems(bytes, ctx, 'OpenPGP data');
                if (Pgp.packets(bytes).packets.length > 0) return { title: 'OpenPGP data', items, notes: [] };
            }
            return failure('The content is not a certificate, key, key store or encrypted-file format this viewer knows.');
        } catch (error) {
            return failure('The file could not be read: ' + (error instanceof Error ? error.message : 'it is damaged.'));
        }
    }

    function ageKeyItem(keys) {
        const rows = [];
        if (keys.created) rows.push(row('Created', keys.created));
        if (keys.secretKeys) rows.push(row('Secret keys', keys.secretKeys + ' private key' + (keys.secretKeys === 1 ? '' : 's') + ' present (not shown)'));
        return {
            heading: 'age keys', status: keys.secretKeys ? { tone: 'warn', text: 'Contains a private key: keep this file secret' } : null,
            rows, lines: keys.publicKeys.map((k) => 'public key ' + k), notes: [],
        };
    }

    return { analyze, outline, validity, MAX_BYTES };
});
