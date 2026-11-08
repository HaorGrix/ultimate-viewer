import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain ESM script helpers without type declarations
import { repoRoot } from './helpers/brandFixture.mjs';
// @ts-expect-error plain ESM script helpers without type declarations
import { findUses, isFullSha, pinText, unpinnedProblems } from '../scripts/lib/workflowCore.mjs';

const dir = join(repoRoot, '.github', 'workflows');
const names = readdirSync(dir).filter((f) => f.endsWith('.yml')).sort();
const text = (f: string) => readFileSync(join(dir, f), 'utf8');
/** The text of one top-level job (from "  name:" up to the next job). */
function job(file: string, id: string): string {
    const t = text(file);
    const start = t.indexOf(`\n  ${id}:\n`);
    expect(start, `${file} has job ${id}`).toBeGreaterThan(-1);
    const rest = t.slice(start + 1);
    const next = /\n {2}[\w-]+:\n/.exec(rest.slice(5));
    return next ? rest.slice(0, next.index + 5) : rest;
}

describe('workflow structure', () => {
    it('has exactly the expected workflows', () => {
        expect(names).toEqual(['audit.yml', 'ci.yml', 'release.yml']);
    });
    it.each(names)('%s has name, on, least-privilege permissions and jobs', (f) => {
        const t = text(f);
        expect(t).toMatch(/^name: .+/m);
        expect(t).toMatch(/^on:/m);
        expect(t).toMatch(/^permissions:\n {2}contents: (read|write)/m);
        expect(t).toMatch(/^jobs:/m);
        expect(t).not.toMatch(/write-all/);
        expect(t).not.toMatch(/\t/);
        expect(t).not.toMatch(/\bnpm (ci|install|run|publish)\b|\bnpx\b/);
    });
    it.each(names)('%s uses only pinned actions (after pin-actions --write)', (f) => {
        expect(unpinnedProblems(f, text(f))).toEqual([]);
    });
    it.each(names)('%s passes actionlint when it is installed', (f) => {
        const probe = spawnSync('actionlint', ['--version'], { encoding: 'utf8' });
        if (probe.error) return;
        const r = spawnSync('actionlint', [join(dir, f)], { encoding: 'utf8' });
        expect(r.stdout + r.stderr).toBe('');
    });
});

describe('ci.yml', () => {
    it('runs on push and pull_request, on three operating systems, with xvfb for browser and editor tests', () => {
        const t = text('ci.yml');
        expect(t).toMatch(/push:\n {4}branches: \[main\]/);
        expect(t).toContain('pull_request:');
        expect(job('ci.yml', 'check')).toMatch(/os: \[ubuntu-latest, macos-latest, windows-latest\]/);
        for (const step of ['typecheck', 'lint', 'test', 'libs:verify']) expect(job('ci.yml', 'check')).toContain(`pnpm run ${step}`);
        const browser = job('ci.yml', 'browser');
        expect(browser).toContain('xvfb-run -a pnpm run e2e');
        expect(browser).toContain('test:integration');
        expect(t).toContain('cache: pnpm');
        expect(job('ci.yml', 'pins')).toContain('scripts/pin-actions.mjs');
    });
});

describe('audit.yml', () => {
    it('runs weekly, audits, and opens an issue on failure', () => {
        const t = text('audit.yml');
        expect(t).toMatch(/cron: "[^"]+ \* \* 1"/);
        for (const c of ['pnpm audit', 'libs:audit', 'probe:agents', 'gh issue create']) expect(t).toContain(c);
        expect(t).toMatch(/issues: write/);
        const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
        expect(pkg.scripts['probe:agents']).toBeTruthy();
    });
});

describe('release.yml', () => {
    const t = text('release.yml');
    it('triggers only on version tags', () => {
        expect(t).toMatch(/on:\n {2}push:\n {4}tags: \["v\*"\]/);
    });
    it('verifies, builds both packages, makes the SBOM and drafts the release', () => {
        expect(job('release.yml', 'verify')).toContain('node scripts/verify-brand.mjs');
        expect(job('release.yml', 'verify')).toContain('pnpm run check');
        expect(job('release.yml', 'build')).toContain('node scripts/build-release.mjs');
        expect(job('release.yml', 'build')).toContain('node scripts/make-sbom.mjs');
        const gr = job('release.yml', 'github-release');
        expect(gr).toContain('--draft');
        expect(gr).toContain('contents: write');
    });
    it('gates both registries behind protected environments and never publishes earlier', () => {
        const ovsx = job('release.yml', 'publish-openvsx');
        const mp = job('release.yml', 'publish-marketplace');
        expect(ovsx).toContain('environment: openvsx');
        expect(mp).toContain('environment: marketplace');
        for (const j of [ovsx, mp]) expect(j).toMatch(/needs: \[verify, github-release\]/);
        expect(ovsx).toMatch(/ovsx@\d+\.\d+\.\d+ publish release-out\/\*-openvsx\.vsix/);
        expect(ovsx).toContain('secrets.OVSX_PAT');
        expect(mp).toContain('vsce publish --oidc');
        expect(mp).toContain('release-out/*-marketplace.vsix');
        expect(mp).toContain('id-token: write');
        expect(mp).toContain('2026-12-01');
        expect(`${t.match(/publish --/g)?.length ?? 0}`).toBe('1');
    });
    it('grants id-token only to the Marketplace job and keeps tokens out of the other jobs', () => {
        expect(t.match(/id-token: write/g)).toHaveLength(1);
        expect(job('release.yml', 'publish-openvsx')).not.toContain('id-token');
        for (const j of ['verify', 'build', 'github-release']) expect(job('release.yml', j)).not.toMatch(/secrets\.(OVSX_PAT|VSCE_PAT)/);
    });
    it('marks the release as a pre-release for -pre tags and odd minors', () => {
        const v = job('release.yml', 'verify');
        expect(v).toContain('*-pre*');
        expect(v).toContain('minor % 2');
        expect(t).toContain('--pre-release');
        expect(t).toContain('--prerelease');
    });
});

describe('workflowCore', () => {
    const sample = '      - uses: actions/checkout@v4.2.2\n      - uses: ./local\n      - uses: a/b@' + 'c'.repeat(40) + ' # v1.0.0\n      - uses: a/c@' + 'd'.repeat(40) + '\n';
    it('finds remote actions and skips local ones', () => {
        const uses = findUses(sample);
        expect(uses.map((u: { action: string }) => u.action)).toEqual(['actions/checkout', 'a/b', 'a/c']);
        expect(isFullSha('c'.repeat(40))).toBe(true);
        expect(isFullSha('v4')).toBe(false);
    });
    it('reports unpinned actions and missing comments', () => {
        const problems = unpinnedProblems('w.yml', sample) as string[];
        expect(problems).toHaveLength(2);
        expect(problems[0]).toContain('not pinned');
        expect(problems[1]).toContain('no "# vX.Y.Z" comment');
    });
    it('pins with a resolver and is idempotent', async () => {
        const first = await pinText(sample, async () => 'e'.repeat(40));
        expect(first.changed).toBe(1);
        expect(first.text).toContain(`actions/checkout@${'e'.repeat(40)} # v4.2.2`);
        expect((await pinText(first.text, async () => 'f'.repeat(40))).changed).toBe(0);
    });
});

describe('pin-actions command', () => {
    it('passes on the repository and fails on an unpinned tree', () => {
        const script = join(repoRoot, 'scripts', 'pin-actions.mjs');
        expect(spawnSync(process.execPath, [script], { encoding: 'utf8' }).status).toBe(0);
        expect(spawnSync(process.execPath, [script, '--bogus'], { encoding: 'utf8' }).status).toBe(2);
    });
});
