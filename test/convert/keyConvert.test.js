import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { generateKeyPairSync, createPrivateKey, X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const K = createRequire(import.meta.url)('../../src/webview/engines/convert/keyConvert.js');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);

function makeCert() {
    const dir = mkdtempSync(join(tmpdir(), 'uvkey-'));
    execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-subj', '/CN=test.example', '-days', '30'], { stdio: 'ignore' });
    return { cert: readFileSync(join(dir, 'c.pem'), 'utf8'), key: readFileSync(join(dir, 'k.pem'), 'utf8') };
}

const { cert, key } = makeCert();
const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });

describe('certificate and key conversion', () => {
    it('offers conversions per extension', () => {
        expect(K.targetsFor('pem').map((t) => t.format)).toEqual(['der', 'details-json', 'details-text']);
        expect(K.targetsFor('crt').map((t) => t.format)).toEqual(['der', 'pem', 'details-json', 'details-text']);
        expect(K.targetsFor('p12')).toEqual([]);
    });

    it('PEM to DER and back is exact for a certificate', async () => {
        const der = await K.convert('pem', 'der', enc(cert));
        expect(der.ok).toBe(true);
        expect(Buffer.from(der.data).equals(new X509Certificate(cert).raw)).toBe(true);
        const pem = await K.convert('der', 'pem', der.data);
        expect(pem.ok).toBe(true);
        expect(new X509Certificate(dec(pem.data)).fingerprint256).toBe(new X509Certificate(cert).fingerprint256);
    });

    it('public key round trips and a PEM with outside text warns about the loss', async () => {
        const der = await K.convert('pub', 'der', enc('# my key\n' + pubPem));
        expect(der.ok).toBe(true);
        expect(der.warnings.join(' ')).toMatch(/outside the BEGIN/);
        expect(Buffer.from(der.data).equals(publicKey.export({ type: 'spki', format: 'der' }))).toBe(true);
        const pem = await K.convert('der', 'pem', der.data);
        expect(dec(pem.data)).toBe(pubPem);
    });

    it('exports certificate details as JSON and text', async () => {
        const json = await K.convert('pem', 'details-json', enc(cert));
        expect(json.ok).toBe(true);
        expect(JSON.stringify(JSON.parse(dec(json.data)))).toContain('test.example');
        const text = await K.convert('pem', 'details-text', enc(cert));
        expect(dec(text.data)).toContain('test.example');
        expect(dec(text.data)).not.toMatch(/PRIVATE/);
    });

    it('refuses private keys in every shape, even beside a certificate', async () => {
        for (const target of ['der', 'details-json']) {
            const alone = await K.convert('pem', target, enc(key));
            expect(alone.ok).toBe(false);
            expect(alone.error.code).toBe('private-key');
            const mixed = await K.convert('pem', target, enc(cert + key));
            expect(mixed.error.code).toBe('private-key');
        }
        const keyDer = createPrivateKey(key).export({ type: 'pkcs8', format: 'der' });
        const r = await K.convert('der', 'pem', new Uint8Array(keyDer));
        expect(r.error.code).toBe('private-key');
        expect(r.error.message).toMatch(/never converts or exports private keys/);
        const ssh = enc('-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----\n');
        expect((await K.convert('pem', 'der', ssh)).error.code).toBe('private-key');
    });

    it('rejects hostile and malformed input without throwing', async () => {
        expect((await K.convert('pem', 'der', enc(cert + cert))).error.message).toMatch(/2 blocks/);
        expect((await K.convert('pem', 'der', enc('-----BEGIN CERTIFICATE-----\n!!!!\n-----END CERTIFICATE-----\n'))).ok).toBe(false);
        expect((await K.convert('pem', 'der', enc('-----BEGIN CERTIFICATE-----\nMIIB\n'))).ok).toBe(false);
        expect((await K.convert('pem', 'der', enc('-----BEGIN PGP PUBLIC KEY BLOCK-----\nAAAA\n-----END PGP PUBLIC KEY BLOCK-----\n'))).error.code).toBe('unsupported');
        expect((await K.convert('der', 'pem', new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x05]))).ok).toBe(false);
        expect((await K.convert('der', 'pem', new Uint8Array([1, 2, 3]))).ok).toBe(false);
        expect((await K.convert('der', 'pem', enc(cert))).error.message).toMatch(/already PEM/);
        expect((await K.convert('pem', 'der', new Uint8Array(0))).ok).toBe(false);
        expect((await K.convert('pem', 'pem', enc(cert))).ok).toBe(false);
        expect((await K.convert('der', 'details-json', new Uint8Array([0x30, 0x80, 0x00, 0x00]))).ok).toBe(false);
    });
});
