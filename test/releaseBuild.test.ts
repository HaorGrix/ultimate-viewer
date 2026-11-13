import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain ESM script helpers without type declarations
import { makeFixture, repoRoot } from './helpers/brandFixture.mjs';
// @ts-expect-error plain ESM script helpers without type declarations
import { parseVersion, preReleaseAdvice, scanPackage, formatSums, parseSums, formatSize } from '../scripts/lib/releaseCore.mjs';

const build = (...args: string[]) => spawnSync(process.execPath, [join(repoRoot, 'scripts', 'build-release.mjs'), ...args], { encoding: 'utf8' });
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], { cwd, encoding: 'utf8' });

describe('version rules', () => {
    it('parses versions and rejects junk', () => {
        expect(parseVersion('0.3.1')).toEqual({ major: 0, minor: 3, patch: 1 });
        expect(parseVersion('1.2.3-pre.1').minor).toBe(2);
        expect(() => parseVersion('v1')).toThrow();
    });
    it('warns, never fails, when the odd-minor convention is broken', () => {
        expect(preReleaseAdvice('0.3.0', true)).toEqual([]);
        expect(preReleaseAdvice('0.4.0', false)).toEqual([]);
        expect(preReleaseAdvice('0.4.0', true)[0]).toContain('odd minor');
        expect(preReleaseAdvice('0.3.0', false)[0]).toContain('Warning');
    });
});

describe('package content scan', () => {
    const files: Record<string, string> = {
        'dist/extension.js': 'ok',
        'dist/extension.js.map': JSON.stringify({ sources: ['/Users/me/src/a.ts'] }),
        'review-pack/a.png': 'x',
        '.env.local': 'A=1',
        'keys/server.pem': 'x',
        'docs/my-secrets.txt': 'x',
        'test/fixtures/a.pdf': 'x',
        'src/token.js': 'const t = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";',
        'src/key.js': '-----BEGIN RSA PRIVATE KEY-----',
        'good/clean.js.map': JSON.stringify({ sources: ['../src/a.ts'] }),
    };
    const problems = scanPackage(Object.keys(files), (f: string) => Buffer.from(files[f])) as string[];
    it('flags each forbidden class', () => {
        for (const needle of ['source map contains absolute paths', 'review pack', 'environment file', 'key file', 'secret', 'test folder', 'test fixture', 'GitHub token', 'private key block']) {
            expect(problems.some((p) => p.includes(needle)), needle).toBe(true);
        }
    });
    it('accepts a clean package', () => {
        expect(scanPackage(['dist/extension.js', 'good/clean.js.map'], (f: string) => Buffer.from(files[f]))).toEqual([]);
    });
});

describe('checksums', () => {
    it('round-trips sorted SHA256SUMS', () => {
        const h = 'a'.repeat(64);
        const text = formatSums({ 'b.vsix': h, 'a.vsix': h });
        expect(text).toBe(`${h}  a.vsix\n${h}  b.vsix\n`);
        expect(parseSums(text)).toEqual({ 'a.vsix': h, 'b.vsix': h });
        expect(formatSize(2048)).toBe('2.0 KB');
    });
});

describe('build-release command', { timeout: 60000 }, () => {
    it('prints help and rejects bad usage', () => {
        expect(build('--help').stdout).toContain('Usage');
        expect(build('--nonsense').status).toBe(2);
        expect(build('--skip-brand-check').status).toBe(2);
    });

    it('dry run on the real repository lists exactly the files vsce would package', () => {
        const r = build('--dry-run', '--allow-dirty', '--skip-brand-check');
        expect(r.status, r.stderr).toBe(0);
        const lines = r.stdout.split('\n');
        const listed = lines.slice(lines.findIndex((l) => l.startsWith('Files to package')) + 1, lines.findIndex((l) => l.startsWith('Dry run complete'))).filter(Boolean);
        const expected = execFileSync(process.execPath, [join(repoRoot, 'node_modules', '@vscode', 'vsce', 'vsce'), 'ls', '--no-dependencies'], { cwd: repoRoot, encoding: 'utf8' }).split('\n').map((l) => l.trim()).filter((l) => l && statSync(join(repoRoot, l)).isFile()).sort();
        expect([...listed].sort()).toEqual(expected);
        for (const forbidden of ['review-pack', '.env', 'test/', 'scripts/', 'documentation/']) expect(listed.some((f) => f.startsWith(forbidden))).toBe(false);
        for (const f of ['.editorconfig', 'brand.config.json', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', '.github/CODEOWNERS']) expect(listed, f).not.toContain(f);
        for (const f of ['README.md', 'CHANGELOG.md', 'THIRD-PARTY-NOTICES.md', 'icon.png', 'src/webview/viewer.js', 'src/webview/libs/jszip.min.js']) expect(listed, f).toContain(f);
        expect(listed).toContain('LICENSE');
        expect(listed).toContain('package.json');
    });

    it('refuses a dirty git tree', () => {
        const dir = mkdtempSync(join(tmpdir(), 'uv-dirty-'));
        git(dir, 'init', '-q');
        writeFileSync(join(dir, 'a.txt'), 'x');
        git(dir, 'add', '-A');
        git(dir, 'commit', '-q', '-m', 'init');
        writeFileSync(join(dir, 'b.txt'), 'y');
        const r = build('--root', dir, '--dry-run');
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('uncommitted changes');
    });

    it('refuses when verify-brand fails', () => {
        const dir = makeFixture({ copyrightHolder: 'COPYRIGHT HOLDER (set before release)' });
        git(dir, 'init', '-q');
        git(dir, 'add', '-A');
        git(dir, 'commit', '-q', '-m', 'init');
        const r = build('--root', dir, '--dry-run');
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('verify-brand failed');
        expect(r.stderr).toContain('copyrightHolder');
    });
});
