import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain ESM script helpers without type declarations
import { repoRoot } from './helpers/brandFixture.mjs';

const read = (f: string) => readFileSync(join(repoRoot, f), 'utf8');

describe('downloaded legal texts', () => {
    const sources = JSON.parse(read('scripts/data/SOURCES.json')).files as Record<string, { source: string; sha256: string }>;
    it.each(Object.entries(sources))('%s matches its recorded hash', (file, entry) => {
        expect(createHash('sha256').update(readFileSync(join(repoRoot, 'scripts/data', file))).digest('hex')).toBe(entry.sha256);
        expect(entry.source).toMatch(/^https:\/\/raw\.githubusercontent\.com\//);
    });
    it('has a template for every id declared as templated', () => {
        const spdx = JSON.parse(read('scripts/data/spdx-ids.json'));
        for (const id of spdx.templates) {
            expect(spdx.ids).toContain(id);
            expect(existsSync(join(repoRoot, 'scripts/data/licenses', `${id}.txt`))).toBe(true);
        }
    });
});

describe('repository hygiene files', () => {
    it('exist', () => {
        for (const f of ['SECURITY.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'LICENSE', '.editorconfig', '.github/CODEOWNERS', '.github/PULL_REQUEST_TEMPLATE.md', '.github/dependabot.yml', '.github/ISSUE_TEMPLATE/bug_report.yml', '.github/ISSUE_TEMPLATE/feature_request.yml', '.github/ISSUE_TEMPLATE/config.yml']) {
            expect(existsSync(join(repoRoot, f)), f).toBe(true);
        }
    });
    it('code of conduct is the Contributor Covenant 2.1', () => {
        const t = read('CODE_OF_CONDUCT.md');
        expect(t).toContain('This Code of Conduct is adapted from the [Contributor Covenant][homepage], version 2.1');
        expect(t).not.toContain('[INSERT CONTACT METHOD]');
    });
    it('issue config disables blank issues and redirects security reports', () => {
        const t = read('.github/ISSUE_TEMPLATE/config.yml');
        expect(t).toContain('blank_issues_enabled: false');
        expect(t).toContain('/security/policy');
    });
    it('PR template carries the required checklist', () => {
        const t = read('.github/PULL_REQUEST_TEMPLATE.md').toLowerCase();
        for (const word of ['tests', 'accessibility', 'bengali', 'documentation', 'no network calls and no telemetry', 'security', 'signed off']) expect(t).toContain(word);
    });
    it('dependabot covers actions and npm weekly with groups', () => {
        const t = read('.github/dependabot.yml');
        expect(t).toContain('package-ecosystem: github-actions');
        expect(t).toContain('package-ecosystem: npm');
        expect(t.match(/interval: weekly/g)).toHaveLength(2);
        expect(t.match(/groups:/g)).toHaveLength(2);
    });
    it('SECURITY.md covers the required sections and the brand marker', () => {
        const t = read('SECURITY.md');
        for (const h of ['Response targets', 'Supported versions', 'In scope', 'Out of scope', 'Safe harbour', '<!-- brand:securityEmail -->']) expect(t).toContain(h);
    });
    it('CONTRIBUTING.md names pnpm, the DCO text and both how-to sections', () => {
        const t = read('CONTRIBUTING.md');
        for (const w of ['pnpm', 'Signed-off-by: Your Name <you@example.com>', 'https://developercertificate.org/', 'How to add a viewer', 'How to add an AI agent target', 'Worktree workflow']) expect(t).toContain(w);
        expect(t).not.toMatch(/\bnpx? /);
    });
    it('.gitignore covers secrets and build output', () => {
        const lines = read('.gitignore').split('\n').map((l) => l.trim());
        for (const p of ['.env*', '*.pem', '*.key', '*secret*', 'release-out/', 'review-pack/', 'node_modules', '.vscode-test', 'dist-test/']) expect(lines, p).toContain(p);
    });
    it('the package never ships brand, conduct or contribution files', () => {
        const t = read('.vscodeignore');
        for (const p of ['brand.config.json', 'CODE_OF_CONDUCT.md', 'CONTRIBUTING.md', 'release-out/**', 'review-pack/**']) expect(t).toContain(p);
    });
    it('the icon is a real PNG', () => {
        expect(readFileSync(join(repoRoot, 'icon.png')).readUInt32BE(0)).toBe(0x89504e47);
    });
});
