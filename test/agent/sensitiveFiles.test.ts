import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveDocumentPath } from '../../src/agent/pathPolicy';
import { refusalMessage, sensitivePathReason, startsPrivateKeyBlock } from '../../src/agent/sensitiveFiles';

const FAKE_VALUE = 'FAKE-NOT-A-REAL-SECRET';

describe('sensitivePathReason', () => {
    it.each([
        '.env', '.env.local', '.env.production', 'app/.env', '.ENV', '.Env.Local', '.env.', '.env ', '.env..', 'prod.env',
        '.env.example.local', '.env.local.bak',
        'a/server.pem', 'k.KEY', 'store.p12', 'store.pfx', 'x.jks', 'x.keystore', 'vault.kdbx', 'cert.tar.pem',
        'id_rsa', 'id_ed25519', 'id_ecdsa', 'id_dsa', 'id_ed25519_sk', 'id_rsa.bak', 'ID_RSA',
        '.ssh/config', 'home/.ssh/known_hosts', '.ssh/anything.txt', '.gnupg/pubring.kbx',
        '.aws/credentials', 'u/.aws/credentials', '.npmrc', '.netrc', '.pypirc', '.git-credentials', '.NPMRC',
        'terraform.tfstate', 'terraform.tfstate.backup', 'infra/prod.TFSTATE',
        'secrets.json', 'secrets.yaml', 'credentials.json', 'Credentials.JSON', 'secrets', 'credentials.',
        'secrets.sops.pem', '.env.sops.local', 'a.sops.key',
    ])('refuses %s', (path) => {
        expect(sensitivePathReason(path)).toBeDefined();
    });

    it.each([
        '.env.example', '.env.sample', '.env.template', '.ENV.EXAMPLE', 'readme.md', 'envelope.txt', 'src/environment.ts',
        'id_rsa.pub', 'id_ed25519.pub', 'docs/ssh-guide.md', 'secret.txt', 'secretsanta.txt', 'credentials-guide.md',
        '.aws/config', 'secrets.sops.yaml', 'prod.sops.json', '.env.sops.yaml', 'x.env.sops', 'a.pdf', 'report.docx',
    ])('allows %s', (path) => {
        expect(sensitivePathReason(path)).toBeUndefined();
    });

    it('catches path tricks', () => {
        expect(sensitivePathReason('docs/../.env')).toBeDefined();
        expect(sensitivePathReason('C:\\work\\.env')).toBeDefined();
        expect(sensitivePathReason('C:\\Users\\a\\.ssh\\notes.txt')).toBeDefined();
        expect(sensitivePathReason('./.env')).toBeDefined();
    });

    it('treats an empty path as not sensitive', () => {
        expect(sensitivePathReason('')).toBeUndefined();
        expect(sensitivePathReason('/')).toBeUndefined();
    });
});

describe('startsPrivateKeyBlock', () => {
    it.each(['PRIVATE KEY', 'ENCRYPTED PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'OPENSSH PRIVATE KEY'])('detects %s', (label) => {
        expect(startsPrivateKeyBlock(`-----BEGIN ${label}-----\n${FAKE_VALUE}\n-----END ${label}-----\n`)).toBe(true);
    });
    it('detects it after a few comment lines and with leading blanks', () => {
        expect(startsPrivateKeyBlock(`# note\n  -----BEGIN PRIVATE KEY-----\n${FAKE_VALUE}`)).toBe(true);
    });
    it('does not flag public keys, certificates or plain text', () => {
        expect(startsPrivateKeyBlock('-----BEGIN PUBLIC KEY-----\nx\n-----END PUBLIC KEY-----')).toBe(false);
        expect(startsPrivateKeyBlock('-----BEGIN CERTIFICATE-----\nx')).toBe(false);
        expect(startsPrivateKeyBlock('hello world')).toBe(false);
    });
});

describe('refusalMessage', () => {
    it('names the file and reason, and tells how to allow it, without any content', () => {
        const m = refusalMessage('.env', 'environment file', 'lm');
        expect(m).toContain('.env');
        expect(m).toContain('environment file');
        expect(m).toContain('ultimateViewer.agentTools.allowSensitiveFiles');
        expect(refusalMessage('.env', 'environment file', 'mcp')).toContain('--allow-sensitive-files');
    });
    it('strips control characters from the name', () => {
        expect(refusalMessage('a\nb', 'credential file', 'lm')).not.toContain('\n' + 'b');
    });
});

let base: string;
let ws: string;
beforeAll(() => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'uv-sensitive-')));
    ws = join(base, 'ws');
    mkdirSync(join(ws, 'docs'), { recursive: true });
    mkdirSync(join(ws, '.ssh'));
    writeFileSync(join(ws, '.env'), `TOKEN=${FAKE_VALUE}\n`);
    writeFileSync(join(ws, '.env.example'), 'TOKEN=\n');
    writeFileSync(join(ws, 'docs', 'notes.txt'), 'plain notes');
    writeFileSync(join(ws, 'docs', 'renamed.txt'), `-----BEGIN OPENSSH PRIVATE KEY-----\n${FAKE_VALUE}\n-----END OPENSSH PRIVATE KEY-----\n`);
    writeFileSync(join(ws, '.ssh', 'x.txt'), 'x');
    symlinkSync(join(ws, '.env'), join(ws, 'harmless.txt'));
    symlinkSync(join(ws, '.ssh'), join(ws, 'docs', 'dotlink'));
});

const opts = (extra: { allowSensitive?: boolean } = {}) => ({ roots: [ws], ...extra });

describe('resolveDocumentPath with the sensitive-file rule', () => {
    it('refuses .env and its spelling variants before reading', async () => {
        for (const p of ['.env', '.ENV', '.env.', 'docs/../.env', join(ws, '.env')]) {
            const r = await resolveDocumentPath(p, opts());
            expect(r, p).toMatchObject({ ok: false, code: 'sensitive' });
        }
    });
    it('refuses a symbolic link with a harmless name that points to a secret file', async () => {
        expect(await resolveDocumentPath('harmless.txt', opts())).toMatchObject({ ok: false, code: 'sensitive' });
    });
    it('refuses a path that reaches a secrets folder through a symbolic link', async () => {
        expect(await resolveDocumentPath('docs/dotlink/x.txt', opts())).toMatchObject({ ok: false, code: 'sensitive' });
    });
    it('refuses a private key under an innocent name, by content', async () => {
        const r = await resolveDocumentPath('docs/renamed.txt', opts());
        expect(r).toMatchObject({ ok: false, code: 'sensitive' });
    });
    it('never echoes file content in the refusal', async () => {
        for (const p of ['.env', 'docs/renamed.txt']) {
            const r = await resolveDocumentPath(p, opts());
            expect(JSON.stringify(r)).not.toContain(FAKE_VALUE);
        }
    });
    it('allows templates and ordinary files', async () => {
        expect(await resolveDocumentPath('.env.example', opts())).toMatchObject({ ok: true });
        expect(await resolveDocumentPath('docs/notes.txt', opts())).toMatchObject({ ok: true });
    });
    it('with the setting on, marks the file so the caller can confirm', async () => {
        expect(await resolveDocumentPath('.env', opts({ allowSensitive: true }))).toMatchObject({ ok: true, sensitive: 'environment file' });
        expect(await resolveDocumentPath('docs/renamed.txt', opts({ allowSensitive: true }))).toMatchObject({ ok: true, sensitive: 'private key content' });
        const plain = await resolveDocumentPath('docs/notes.txt', opts({ allowSensitive: true }));
        expect(plain).toMatchObject({ ok: true });
        expect('sensitive' in plain).toBe(false);
    });
});
