import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain ESM script helpers without type declarations
import { repoRoot } from './helpers/brandFixture.mjs';
// @ts-expect-error plain ESM script helpers without type declarations
import { parseLock, buildSbom, validateSbom } from '../scripts/lib/sbomCore.mjs';

const LOCK = `lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      left-pad:
        specifier: ^1.0.0
        version: 1.3.0
    devDependencies:
      '@scope/tool':
        specifier: ^2.0.0
        version: 2.1.0(peer@1.0.0)

packages:

  '@scope/tool@2.1.0':
    resolution: {integrity: sha512-AAAA}

  left-pad@1.3.0:
    resolution: {integrity: sha512-qrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz01234567==}

snapshots:

  left-pad@1.3.0: {}
`;

describe('parseLock', () => {
    it('reads root dependencies, strips peer suffixes and finds integrity', () => {
        const { deps, integrity } = parseLock(LOCK);
        expect(deps).toEqual([{ name: 'left-pad', scope: 'dependencies', version: '1.3.0' }, { name: '@scope/tool', scope: 'devDependencies', version: '2.1.0' }]);
        expect(integrity['left-pad@1.3.0']).toMatch(/^sha512-/);
    });
});

const real = () => {
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    const vendored = JSON.parse(readFileSync(join(repoRoot, 'src', 'webview', 'libs', 'MANIFEST.json'), 'utf8'));
    return { pkg, vendored, bom: buildSbom({ root: repoRoot, pkg, lockText: readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf8'), vendored, commit: 'a'.repeat(40), timestamp: '2026-11-08T00:00:00.000Z' }) };
};

describe('buildSbom on the real repository', () => {
    const { pkg, vendored, bom } = real();
    it('is valid CycloneDX 1.5 (structural)', () => {
        expect(validateSbom(bom)).toEqual([]);
        expect(bom.specVersion).toBe('1.5');
        expect(bom.metadata.component.version).toBe(pkg.version);
    });
    it('lists every vendored library with version, SHA-256, licence and source', () => {
        for (const [file, e] of Object.entries(vendored.libraries) as [string, { sha256: string; license: string; source: string }][]) {
            const c = bom.components.find((x: { properties?: { value: string }[] }) => x.properties?.some((p) => p.value === `src/webview/libs/${file}`));
            expect(c, file).toBeTruthy();
            expect(c.hashes[0]).toEqual({ alg: 'SHA-256', content: e.sha256 });
            expect(c.licenses, file).toBeTruthy();
            expect(c.externalReferences[0].url).toBe(e.source);
            expect(c.version).toBeTruthy();
        }
    });
    it('lists the lockfile devDependencies with sha-512 hashes', () => {
        const tool = bom.components.find((x: { name: string }) => x.name === 'esbuild');
        expect(tool.hashes[0].alg).toBe('SHA-512');
        expect(tool.purl).toMatch(/^pkg:npm\/esbuild@/);
    });
    it('is deterministic for the same commit', () => {
        expect(JSON.stringify(real().bom)).toBe(JSON.stringify(bom));
    });
});

describe('validateSbom', () => {
    const { bom } = real();
    const clone = () => JSON.parse(JSON.stringify(bom));
    it('rejects a wrong format, version and serial number', () => {
        const a = clone();
        a.bomFormat = 'x';
        a.specVersion = '1.4';
        a.serialNumber = 'nope';
        const errors = validateSbom(a) as string[];
        expect(errors.length).toBe(3);
    });
    it('rejects duplicate refs, bad hashes, bad purls and nameless components', () => {
        const a = clone();
        a.components[1]['bom-ref'] = a.components[0]['bom-ref'];
        a.components[2].hashes = [{ alg: 'SHA-256', content: 'abc' }];
        a.components[3].purl = 'npm:bad';
        delete a.components[4].name;
        const errors = (validateSbom(a) as string[]).join('\n');
        expect(errors).toContain('duplicate bom-ref');
        expect(errors).toContain('hash content');
        expect(errors).toContain('invalid purl');
        expect(errors).toContain('name missing');
    });
});

describe('make-sbom command', { timeout: 60000 }, () => {
    it('validates a file and fails on a broken one', () => {
        const dir = mkdtempSync(join(tmpdir(), 'uv-sbom-'));
        const ok = join(dir, 'ok.json');
        const bad = join(dir, 'bad.json');
        writeFileSync(ok, JSON.stringify(real().bom));
        writeFileSync(bad, JSON.stringify({ bomFormat: 'CycloneDX' }));
        const script = join(repoRoot, 'scripts', 'make-sbom.mjs');
        expect(spawnSync(process.execPath, [script, '--validate', ok], { encoding: 'utf8' }).status).toBe(0);
        expect(spawnSync(process.execPath, [script, '--validate', bad], { encoding: 'utf8' }).status).toBe(1);
        expect(spawnSync(process.execPath, [script, '--wat'], { encoding: 'utf8' }).status).toBe(2);
    });
    it('writes the SBOM and adds it to an existing SHA256SUMS', () => {
        const dir = mkdtempSync(join(tmpdir(), 'uv-sbom-out-'));
        writeFileSync(join(dir, 'SHA256SUMS'), `${'b'.repeat(64)}  a.vsix\n`);
        const r = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'make-sbom.mjs'), '--out-dir', dir], { encoding: 'utf8' });
        expect(r.status, r.stderr).toBe(0);
        const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8');
        expect(sums).toContain('a.vsix');
        expect(sums).toContain('-sbom.cdx.json');
    });
});
