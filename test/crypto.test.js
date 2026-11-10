import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeyPairSync, createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const dir = join(__dirname, '..', 'src', 'webview', 'engines', 'crypto');
const A = require(join(dir, 'asn1.js'));
const Pem = require(join(dir, 'pem.js'));
const Stores = require(join(dir, 'keystores.js'));
const Pgp = require(join(dir, 'pgp.js'));
const Sops = require(join(dir, 'sops.js'));
const Text = require(join(dir, 'keyText.js'));
const { analyze } = require(join(dir, 'analyze.js'));

const fixture = (name) => new Uint8Array(readFileSync(join(__dirname, 'fixtures', 'crypto', name)));
const digest = async (alg, bytes) => new Uint8Array(createHash(alg.replace('-', '').toLowerCase()).update(bytes).digest());
const NOW = Date.parse('2026-12-01T00:00:00Z');
const run = (bytes, now) => analyze(bytes, { now: now ?? NOW, digest });
const flat = (model) => JSON.stringify(model);
const rowsOf = (model) => Object.fromEntries(model.items.flatMap((i) => i.rows).filter((r) => r.k).map((r) => [r.k, r.v]));

// ---- a tiny DER writer for building test files --------------------------------
const len = (n) => (n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255]);
const tlv = (tag, ...parts) => { const body = Buffer.concat(parts.map((p) => Buffer.from(p))); return Buffer.concat([Buffer.from([tag, ...len(body.length)]), body]); };
const seq = (...p) => tlv(0x30, ...p);
const set = (...p) => tlv(0x31, ...p);
const oid = (s) => { const a = s.split('.').map(Number); const b = [a[0] * 40 + a[1]]; for (const n of a.slice(2)) { const parts = [n & 127]; let v = n >> 7; while (v) { parts.unshift((v & 127) | 128); v >>= 7; } b.push(...parts); } return tlv(6, b); };
const int = (n) => tlv(2, [n]);
const octet = (b) => tlv(4, b);
const ctx = (n, ...p) => tlv(0xa0 + n, ...p);
const bmp = (s) => tlv(30, Buffer.from(s, 'utf16le').swap16());
const pem = (label, der) => `-----BEGIN ${label}-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END ${label}-----\n`;

const certPem = readFileSync(join(__dirname, 'fixtures', 'crypto', 'ec.crt'), 'utf8');
const certDer = Buffer.from(Pem.parse(certPem).blocks[0].bytes);

describe('ASN.1 reader', () => {
    it('reads nested structures, long lengths, OIDs and integers', () => {
        const der = seq(int(5), oid('1.2.840.113549.1.1.11'), tlv(2, [0, 0xff, 0xff]), octet(Buffer.alloc(300, 1)));
        const { node } = A.parse(new Uint8Array(der));
        expect(node.children).toHaveLength(4);
        expect(A.integerNumber(node.children[0])).toBe(5);
        expect(A.oid(node.children[1])).toBe('1.2.840.113549.1.1.11');
        expect(A.bitLength(A.integerBytes(node.children[2]))).toBe(16);
        expect(A.content(node.children[3])).toHaveLength(300);
    });
    it('reads the BER indefinite form', () => {
        const der = Buffer.concat([Buffer.from([0x30, 0x80]), int(1), Buffer.from([0, 0])]);
        expect(A.parse(new Uint8Array(der)).node.children).toHaveLength(1);
    });
    it('rejects truncated data, lying lengths and an unclosed indefinite element', () => {
        const der = seq(int(1), octet(Buffer.alloc(40, 7)));
        for (let n = 0; n < der.length; n++) expect(() => A.parse(new Uint8Array(der.subarray(0, n)))).toThrow();
        expect(() => A.parse(new Uint8Array([0x04, 0x84, 0xff, 0xff, 0xff, 0xff, 1]))).toThrow(/longer/);
        expect(() => A.parse(new Uint8Array([0x30, 0x80, 0x02, 0x01, 0x01]))).toThrow(/not closed/);
        expect(() => A.parse(new Uint8Array([0x04, 0x80]))).toThrow(/indefinite/);
    });
    it('stops at the depth and element caps', () => {
        const deep = Buffer.concat([...Array(5000).fill(Buffer.from([0x30, 0x80])), ...Array(5000).fill(Buffer.from([0, 0]))]);
        expect(() => A.parse(new Uint8Array(deep))).toThrow(/too deeply/);
        const wide = tlv(0x30, Buffer.concat(Array(70000).fill(int(1))));
        expect(() => A.parse(new Uint8Array(wide))).toThrow(/too many/);
    });
    it('decodes times, strings and refuses bad ones', () => {
        const utc = A.parse(new Uint8Array(tlv(23, Buffer.from('261210000346Z')))).node;
        expect(A.time(utc)).toBe('2026-12-10T00:03:46.000Z');
        expect(A.time(A.parse(new Uint8Array(tlv(24, Buffer.from('20991301000000Z')))).node)).toBeNull();
        expect(A.string(A.parse(new Uint8Array(bmp('Zoë'))).node)).toBe('Zoë');
        expect(A.string(A.parse(new Uint8Array(tlv(12, Buffer.from('a\u0000b')))).node)).toBe('a�b');
    });
});

describe('PEM reader', () => {
    it('lists blocks, decodes bodies, flags damage and caps the count', () => {
        const text = pem('CERTIFICATE', certDer) + '\nnoise\n' + pem('PUBLIC KEY', Buffer.alloc(10, 1)) + '-----BEGIN CERTIFICATE-----\nAAAA\n';
        const { blocks } = Pem.parse(text);
        expect(blocks.map((b) => b.label)).toEqual(['CERTIFICATE', 'PUBLIC KEY', 'CERTIFICATE']);
        expect(blocks[0].error).toBeNull();
        expect(blocks[2].error).toMatch(/no matching END/);
        expect(Pem.parse('-----BEGIN X-----\n!!!\n-----END X-----').blocks[0].error).toMatch(/base64/);
        expect(Pem.parse(pem('X', Buffer.alloc(3)).repeat(800)).blocks.length).toBe(500);
    });
    it('verifies the OpenPGP checksum', () => {
        const good = Pem.parse(Buffer.from(fixture('pgp-public.asc')).toString('latin1')).blocks[0];
        expect(good.checksum).toBe('ok');
        const bad = Pem.parse(Buffer.from(fixture('pgp-public.asc')).toString('latin1').replace(/\n=....\n/, '\n=AAAA\n')).blocks[0];
        expect(bad.checksum).toBe('bad');
    });
});

describe('certificates', () => {
    it('shows the fields, expiry state and fingerprints that match the hash of the file', async () => {
        const model = await run(fixture('ec.crt'));
        expect(model.title).toBe('Certificate');
        const r = rowsOf(model);
        expect(r.Subject).toBe('CN=ec.test, O=Test Org');
        expect(r['Public key']).toBe('EC, P-256 (prime256v1), 256 bits');
        expect(r['Signature algorithm']).toBe('ecdsa-with-SHA256');
        expect(r['Key usage']).toBe('Digital Signature, Key Encipherment');
        expect(r['Extended key usage']).toBe('TLS server authentication, TLS client authentication');
        expect(r['Subject alternative names']).toBe('DNS: ec.test');
        expect(flat(model)).toContain('IP: 10.0.0.1');
        expect(flat(model)).toContain('Email: a@ec.test');
        const sha256 = createHash('sha256').update(certDer).digest('hex').toUpperCase().match(/../g).join(':');
        expect(r['SHA-256 fingerprint']).toBe(sha256);
        expect(r['SHA-1 fingerprint']).toBe(createHash('sha1').update(certDer).digest('hex').toUpperCase().match(/../g).join(':'));
    });
    it('warns near expiry, and reports expired and not-yet-valid certificates', async () => {
        const status = async (now) => (await run(fixture('ec.crt'), now)).items[1].status;
        expect((await status(Date.parse('2027-12-01T00:00:00Z'))).tone).toBe('warn');
        expect((await status(Date.parse('2027-12-01T00:00:00Z'))).text).toMatch(/Expires soon: in \d+ days/);
        expect((await status(Date.parse('2028-02-01T00:00:00Z')))).toMatchObject({ tone: 'bad' });
        expect((await status(Date.parse('2026-01-01T00:00:00Z')))).toMatchObject({ tone: 'warn', text: expect.stringMatching(/Not valid yet/) });
        expect((await status(NOW)).tone).toBe('ok');
    });
    it('reads a certificate request and a bare DER certificate', async () => {
        const csr = await run(fixture('ec.csr'));
        expect(csr.title).toBe('Certificate request');
        expect(rowsOf(csr).Subject).toBe('CN=ec.test');
        expect(flat(csr)).toContain('DNS: ec.test');
        const der = await run(new Uint8Array(certDer));
        expect(der.title).toBe('Certificate');
    });
    it('never throws on a damaged certificate, at any cut point', async () => {
        for (let n = 0; n < certDer.length; n += 7) {
            const model = await run(new Uint8Array(certDer.subarray(0, n)));
            expect(model.items.length > 0 || typeof model.error === 'string').toBe(true);
        }
        const flipped = new Uint8Array(certDer);
        for (let i = 0; i < flipped.length; i += 11) flipped[i] ^= 0xff;
        await expect(run(flipped)).resolves.toBeDefined();
    });
});

describe('private keys are never shown', () => {
    const bodies = (text) => Pem.parse(text).blocks.map((b) => Buffer.from(b.bytes).toString('base64'));
    const noLeak = (model, text) => {
        const out = flat(model);
        for (const body of bodies(text)) for (let i = 0; i + 24 <= body.length; i += 8) expect(out).not.toContain(body.slice(i, i + 24));
        expect(out).toContain('private key present (not shown)');
    };
    it('RSA PKCS#8, PKCS#1 and EC keys show algorithm and size only', async () => {
        const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const ec = generateKeyPairSync('ec', { namedCurve: 'secp384r1' });
        const ed = generateKeyPairSync('ed25519');
        const cases = [
            [rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }), 'RSA', '2048 bits'],
            [rsa.privateKey.export({ type: 'pkcs1', format: 'pem' }), 'RSA', '2048 bits'],
            [ec.privateKey.export({ type: 'pkcs8', format: 'pem' }), 'EC', 'P-384'],
            [ec.privateKey.export({ type: 'sec1', format: 'pem' }), 'EC', 'P-384'],
            [ed.privateKey.export({ type: 'pkcs8', format: 'pem' }), 'Ed25519', '256 bits'],
        ];
        for (const [text, algorithm, size] of cases) {
            const model = await run(new Uint8Array(Buffer.from(text)));
            const r = rowsOf(model);
            expect(r.Algorithm).toBe(algorithm);
            expect(r.Size).toContain(size);
            noLeak(model, text);
            const der = await run(new Uint8Array(Buffer.from(Pem.parse(text).blocks[0].bytes)));
            expect(der.title).toBe('Private key');
            noLeak(der, text);
        }
    });
    it('an encrypted key is reported as encrypted', async () => {
        const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
        const text = rsa.privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'pw' });
        const model = await run(new Uint8Array(Buffer.from(text)));
        expect(rowsOf(model).Protection).toBe('encrypted with a password');
        noLeak(model, text);
    });
    it('an OpenSSH private key and an age secret key reveal only type and presence', async () => {
        const sentinel = 'SECRETSECRETSECRETSECRET';
        const str = (b) => { const x = Buffer.from(b); const l = Buffer.alloc(4); l.writeUInt32BE(x.length); return Buffer.concat([l, x]); };
        const pub = Buffer.concat([str('ssh-ed25519'), str(Buffer.alloc(32, 9))]);
        const n = Buffer.alloc(4); n.writeUInt32BE(1);
        const body = Buffer.concat([Buffer.from('openssh-key-v1\0'), str('none'), str('none'), str(''), n, str(pub), str(Buffer.from(sentinel))]);
        const model = await run(new Uint8Array(Buffer.from(pem('OPENSSH PRIVATE KEY', body))));
        expect(rowsOf(model).Algorithm).toBe('ssh-ed25519');
        expect(flat(model)).not.toContain(Buffer.from(sentinel).toString('base64').slice(0, 20));
        expect(flat(model)).not.toContain(sentinel);
        const secret = 'AGE-SECRET-KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ';
        const age = await run(new Uint8Array(Buffer.from('# created: 2026-01-01\n# public key: age1abc\n' + secret + '\n')));
        expect(flat(age)).not.toContain('QQQQQQQQ');
        expect(flat(age)).toContain('private key present (not shown)');
    });
    it('a PGP secret key block hides the secret part', async () => {
        // A secret key packet (tag 5): version 4, time, RSA, n, e, then "secret" bytes.
        const mpiOf = (bits, fill) => Buffer.concat([Buffer.from([bits >> 8, bits & 255]), Buffer.alloc(Math.ceil(bits / 8), fill)]);
        const body = Buffer.concat([Buffer.from([4, 0, 0, 0, 1, 1]), mpiOf(2048, 0xab), mpiOf(17, 1), Buffer.from([0]), Buffer.alloc(64, 0x5e)]);
        const packet = Buffer.concat([Buffer.from([0xc5, 255, 0, 0, body.length >> 8, body.length & 255]), body]);
        const text = pem('PGP PRIVATE KEY BLOCK', packet).replace(/(\n-----END)/, '\n=AAAA$1');
        const model = await run(new Uint8Array(Buffer.from(text)));
        expect(flat(model)).toContain('private key present (not shown)');
        expect(flat(model)).toContain('NOT password protected');
        expect(flat(model)).not.toContain('XXXXXXXX');
    });
});

describe('public keys', () => {
    it('PEM and OpenSSH public keys get a fingerprint', async () => {
        const rsa = generateKeyPairSync('rsa', { modulusLength: 3072 });
        const text = rsa.publicKey.export({ type: 'spki', format: 'pem' });
        const model = await run(new Uint8Array(Buffer.from(text)));
        const r = rowsOf(model);
        expect(r.Size).toBe('3072 bits');
        expect(r['Public exponent']).toBe('65537');
        const der = rsa.publicKey.export({ type: 'spki', format: 'der' });
        expect(r['SHA-256 fingerprint (of the key info)']).toBe(createHash('sha256').update(der).digest('hex').toUpperCase().match(/../g).join(':'));
        const ssh = await run(fixture('ed25519.pub'));
        expect(rowsOf(ssh)['SHA-256 fingerprint']).toBe('SHA256:D1fBd/6QiVfSlcJ/30qxDFtSW9MSncjhmIf7t1BC+9I');
        const pkcs1 = rsa.publicKey.export({ type: 'pkcs1', format: 'pem' });
        expect(rowsOf(await run(new Uint8Array(Buffer.from(pkcs1)))).Size).toBe('3072 bits');
    });
});

describe('PKCS#12 and Java key stores', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const keyDer = rsa.privateKey.export({ type: 'pkcs8', format: 'der' });
    const attrs = set(seq(oid('1.2.840.113549.1.9.20'), set(bmp('my key'))));
    const certBag = seq(oid('1.2.840.113549.1.12.10.1.3'), ctx(0, seq(oid('1.2.840.113549.1.9.22.1'), ctx(0, octet(certDer)))), attrs);
    const keyBag = seq(oid('1.2.840.113549.1.12.10.1.1'), ctx(0, keyDer), attrs);
    const data = (safe) => seq(oid('1.2.840.113549.1.7.1'), ctx(0, octet(safe)));
    const encrypted = seq(oid('1.2.840.113549.1.7.6'), ctx(0, seq(int(0), seq(oid('1.2.840.113549.1.7.1'),
        seq(oid('1.2.840.113549.1.5.13'), seq(seq(oid('1.2.840.113549.1.5.12'), seq(octet(Buffer.alloc(8)), tlv(2, [0x08, 0x00]))), seq(oid('2.16.840.1.101.3.4.1.42'), octet(Buffer.alloc(16))))),
        tlv(0x80, Buffer.alloc(32, 0x33))))));
    const authSafe = (...infos) => seq(...infos);
    const pfx = (...infos) => seq(int(3), data(authSafe(...infos)), seq(seq(seq(oid('2.16.840.1.101.3.4.2.1'), tlv(5, [])), octet(Buffer.alloc(32))), octet(Buffer.alloc(8)), tlv(2, [1])));

    it('lists the certificate, the key (size only) and an encrypted container', async () => {
        const file = pfx(data(seq(certBag, keyBag)), encrypted);
        const model = await run(new Uint8Array(file));
        expect(model.title).toBe('PKCS#12 key store');
        const out = flat(model);
        expect(out).toContain('Certificate \\"my key\\"');
        expect(out).toContain('CN=ec.test, O=Test Org');
        expect(out).toContain('Private key \\"my key\\"');
        expect(out).toContain('2048 bits');
        expect(out).toContain('Encrypted, not decoded (password needed)');
        expect(out).toContain('AES-256-CBC');
        expect(out).toContain('2048 iterations');
        for (let i = 0; i + 24 <= keyDer.length; i += 16) expect(out).not.toContain(keyDer.subarray(i, i + 24).toString('base64'));
    });
    it('survives every truncation of a key store', async () => {
        const file = pfx(data(seq(certBag, keyBag)), encrypted);
        for (let n = 0; n < file.length; n += 9) await expect(run(new Uint8Array(file.subarray(0, n)))).resolves.toBeDefined();
    });
    it('reads a Java key store and refuses damage', async () => {
        const model = await run(fixture('test.jks'));
        expect(model.title).toBe('Java key store');
        expect(flat(model)).toContain('CN=jks.test');
        expect(flat(model)).toContain('Encrypted private key (not shown)');
        const bytes = fixture('test.jks');
        for (let n = 0; n < bytes.length; n += 37) await expect(run(bytes.subarray(0, n))).resolves.toBeDefined();
        const claimsMany = new Uint8Array(bytes);
        claimsMany.set([0xff, 0xff, 0xff, 0xff], 8);
        expect((await run(claimsMany)).error).toMatch(/too many entries/);
        expect(Stores.isPkcs12(new Uint8Array([1, 2, 3]))).toBe(false);
    });
});

describe('OpenPGP', () => {
    it('summarises a public key block with the fingerprint gpg reports', async () => {
        const model = await run(fixture('pgp-public.asc'));
        const out = flat(model);
        expect(out).toContain('A79C4135E15638E9EC0586B9A16E1E8A3A25D240');
        expect(out).toContain('Test User <t@example.test>');
        expect(out).toContain('RSA, 3072 bits');
        expect(out).toContain('Curve25519');
        const binary = await run(fixture('pgp-public.gpg'));
        expect(flat(binary)).toContain('A79C4135E15638E9EC0586B9A16E1E8A3A25D240');
    });
    it('reports cut and non-packet data without throwing', async () => {
        const bytes = fixture('pgp-public.gpg');
        for (let n = 1; n < bytes.length; n += 53) await expect(run(bytes.subarray(0, n))).resolves.toBeDefined();
        const { error } = Pgp.packets(new Uint8Array([0x01, 0x02]));
        expect(error).toMatch(/not an OpenPGP packet/);
    });
});

describe('SOPS and age', () => {
    it('lists the recipients, version and counts of every SOPS form without any decrypted value', async () => {
        for (const name of ['enc.sops.yaml', 'enc.sops.json', 'enc.sops.env']) {
            const model = await run(fixture(name));
            const out = flat(model);
            expect(model.title).toBe('SOPS encrypted file');
            expect(out).toContain('age1e4harq338euy9rhgnfld9lqaje6e5dw9n8v6jx8rsmdvx9dlvdcsmz3g9y');
            expect(out).toContain('3.13.2');
            expect(rowsOf(model)['Values not encrypted']).toBe('0');
            expect(out).not.toMatch(/ENC\[AES256_GCM/);
            expect(out).not.toContain('BEGIN AGE ENCRYPTED FILE');
        }
        expect(rowsOf(await run(fixture('enc.sops.yaml')))['Encrypted values']).toBe('3');
    });
    it('says so when a file has no SOPS block', () => {
        expect(() => Sops.read('a: 1\n')).toThrow(/No SOPS metadata/);
        expect(Sops.looksLikeSops('a: 1\n')).toBe(false);
    });
    it('reads the age header in binary and armoured form, and rejects a damaged one', async () => {
        for (const name of ['hello.age', 'hello-armored.age']) {
            const model = await run(fixture(name));
            expect(model.title).toBe('age encrypted file');
            const r = rowsOf(model);
            expect(r.Recipients).toBe('1');
            expect(flat(model)).toContain('X25519');
        }
        expect(() => Text.ageHeader(new Uint8Array(Buffer.from('age-encryption.org/v1\n-> X25519 abc\n')))).toThrow(/cut short/);
        expect(() => Text.ageHeader(new Uint8Array(Buffer.from('nope')))).toThrow(/not an age file/);
    });
});

describe('JSON Web Tokens', () => {
    const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    it('decodes the header and claims, dates the times and flags an expired or unsigned token', async () => {
        const token = b64u({ alg: 'HS256', typ: 'JWT' }) + '.' + b64u({ sub: '1', exp: 1516239999, iat: 1516239022 }) + '.' + Buffer.alloc(32, 1).toString('base64url');
        const model = await run(new Uint8Array(Buffer.from(token + '\n')));
        expect(model.title).toBe('JSON Web Token');
        expect(model.items[0].status.tone).toBe('bad');
        expect(flat(model)).toContain('2018-01-18T01:46:39.000Z');
        const none = b64u({ alg: 'none' }) + '.' + b64u({ a: 1 }) + '.';
        expect(flat(await run(new Uint8Array(Buffer.from(none))))).toContain('not signed');
    });
    it('rejects text that only looks like a token', async () => {
        const model = await run(new Uint8Array(Buffer.from('aaaaaaaaaaaa.bbbbbbbbbbbbbb.cccc')));
        expect(model.error).toMatch(/could not be read|does not hold/);
    });
});

describe('hostile and unknown input', () => {
    it('empty, oversized and random files return an error model, never a throw or a hang', async () => {
        expect((await run(new Uint8Array(0))).error).toMatch(/empty/);
        expect((await run(new Uint8Array(17 * 1024 * 1024))).error).toMatch(/larger/);
        let seed = 1;
        for (let i = 0; i < 40; i++) {
            const bytes = new Uint8Array(200 + i * 13).map(() => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed >> 16; });
            if (i % 3 === 0) bytes[0] = 0x30;
            if (i % 3 === 1) bytes[0] = 0xc6;
            await expect(run(bytes)).resolves.toBeDefined();
        }
    });
    it('an unknown ASN.1 file shows an outline and a plain text file says it is not a key', async () => {
        const outline = await run(new Uint8Array(seq(int(1), oid('1.2.3.4'))));
        expect(outline.title).toBe('ASN.1 data');
        expect((await run(new Uint8Array(Buffer.from('hello world, nothing here')))).error).toMatch(/does not hold/);
    });
});
