import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error plain ESM script helpers without type declarations
import { makeFixture, setConfig, repoRoot } from './helpers/brandFixture.mjs';
// @ts-expect-error plain ESM script helpers without type declarations
import { planBrand, formatPlan } from '../scripts/lib/brandApply.mjs';
// @ts-expect-error plain ESM script helpers without type declarations
import { replacePhrase, renderLicense, renderCodeOfConduct, markerValues, applyMarkers } from '../scripts/lib/brandCore.mjs';

const run = (dir: string, ...args: string[]) => spawnSync(process.execPath, [join(repoRoot, 'scripts', 'apply-brand.mjs'), '--root', dir, ...args], { encoding: 'utf8' });
const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');

describe('replacePhrase', () => {
    it('replaces whole phrases only', () => {
        expect(replacePhrase('Ultimate Viewer and Ultimate Viewers and Ultimate Viewer-এ', 'Ultimate Viewer', 'Nimbus').text).toBe('Nimbus and Ultimate Viewers and Nimbus-এ');
    });
    it('does nothing when the name is unchanged', () => {
        expect(replacePhrase('Ultimate Viewer', 'Ultimate Viewer', 'Ultimate Viewer')).toEqual({ text: 'Ultimate Viewer', count: 0 });
    });
    it('does not touch command and setting ids', () => {
        expect(replacePhrase('ultimateViewer.print UltimateViewerProvider', 'Ultimate Viewer', 'Nimbus').text).toBe('ultimateViewer.print UltimateViewerProvider');
    });
});

describe('licence and conduct rendering', () => {
    it('fills the holder and year into MIT, Apache-2.0 and FSL-1.1-MIT', () => {
        for (const id of ['MIT', 'Apache-2.0', 'FSL-1.1-MIT']) {
            const text = renderLicense(id, '2027', 'Example Ltd') as string;
            expect(text).toContain('2027 Example Ltd');
            expect(text).not.toMatch(/<year>|\[yyyy\]|\$\{year\}/);
        }
        expect(renderLicense('GPL-3.0-only', '2027', 'X')).toBeNull();
    });
    it('puts the contact into the Contributor Covenant and drops the front matter', () => {
        const text = renderCodeOfConduct('conduct@example.org') as string;
        expect(text.startsWith('# Contributor Covenant Code of Conduct')).toBe(true);
        expect(text).toContain('community leaders responsible for enforcement at conduct@example.org.');
        expect(text).not.toContain('[INSERT CONTACT METHOD]');
    });
    it('rewrites marker pairs only', () => {
        const text = 'a <!-- brand:securityEmail -->old<!-- /brand --> b';
        expect(markerValues(text)).toEqual({ securityEmail: 'old' });
        expect(applyMarkers(text, { securityEmail: 'new@x.org' })).toBe('a <!-- brand:securityEmail -->new@x.org<!-- /brand --> b');
    });
});

describe('apply-brand on a tree whose config equals the current values', () => {
    it('changes nothing except the files generated from the owner placeholders', () => {
        const dir = makeFixture();
        const files = (planBrand(dir) as { file: string }[]).map((p) => p.file).sort();
        expect(files).toEqual(['.github/CODEOWNERS', 'CODE_OF_CONDUCT.md', 'SECURITY.md']);
    });
    it('reaches zero changes after --write and a second dry run', () => {
        const dir = makeFixture();
        expect(run(dir, '--write').status).toBe(0);
        expect(planBrand(dir)).toEqual([]);
        expect(run(dir, '--check').status).toBe(0);
    });
    it('the real repository keeps its identity files when its config is applied', () => {
        const plan = planBrand(repoRoot) as { file: string }[];
        expect(plan.map((p) => p.file).filter((f) => !['LICENSE', 'SECURITY.md'].includes(f))).toEqual([]);
    });
});

describe('apply-brand renames', () => {
    const overrides = { productName: 'Nimbus Viewer', documentViewerName: 'Nimbus Document Viewer', displayName: 'Nimbus Viewer: PDF, Spreadsheet, Word & More', displayNameBn: 'Nimbus Viewer: PDF, স্প্রেডশিট', copyrightHolder: 'Example Ltd', license: 'Apache-2.0', securityEmail: 'sec@example.org', publisher: { vscodeMarketplace: 'examplehq', openVsx: 'exampleorg' } };

    it('dry run prints a diff-style report and writes nothing', () => {
        const dir = makeFixture(overrides);
        const before = read(dir, 'README.md');
        const r = run(dir);
        expect(r.status).toBe(0);
        expect(r.stdout).toContain('README.md');
        expect(r.stdout).toMatch(/\d+ - # Ultimate Viewer/);
        expect(r.stdout).toContain('Dry run only');
        expect(read(dir, 'README.md')).toBe(before);
        expect(run(dir, '--check').status).toBe(1);
    });

    it('--write renames allow-listed files and leaves history, competitors, ids and fixtures alone', () => {
        const dir = makeFixture(overrides);
        const changelog = read(dir, 'CHANGELOG.md');
        const competitors = read(dir, 'documentation/Competitor-Features.md');
        const notices = read(dir, 'THIRD-PARTY-NOTICES.md');
        expect(run(dir, '--write').status).toBe(0);
        const pkg = JSON.parse(read(dir, 'package.json'));
        expect(pkg.publisher).toBe('examplehq');
        expect(pkg.license).toBe('Apache-2.0');
        expect(pkg.contributes.customEditors[0].displayName).toBe('Nimbus Document Viewer');
        expect(JSON.stringify(pkg)).toContain('ultimateViewer.preview');
        expect(JSON.parse(read(dir, 'package.nls.json')).displayName).toBe('Nimbus Viewer: PDF, Spreadsheet, Word & More');
        expect(read(dir, 'README.md').split('\n')[0]).toBe('# Nimbus Viewer');
        expect(read(dir, 'src/logger.ts')).toContain("createOutputChannel('Nimbus Viewer')");
        expect(read(dir, 'src/webview/i18n.js')).not.toContain('Ultimate Viewer');
        expect(read(dir, 'l10n/bundle.l10n.bn.json')).toContain('Nimbus Viewer ডিস্কে আপডেট হয়েছে');
        expect(read(dir, 'l10n/bundle.l10n.bn.json')).not.toContain('Ultimate Viewer');
        expect(read(dir, 'documentation/Overview.md').split('\n')[0]).toContain('Nimbus Viewer');
        expect(read(dir, 'LICENSE')).toContain('Apache License');
        expect(read(dir, 'LICENSE')).toContain('2026 Example Ltd');
        expect(read(dir, 'SECURITY.md')).toContain('<!-- brand:securityEmail -->sec@example.org<!-- /brand -->');
        expect(read(dir, 'CHANGELOG.md')).toBe(changelog);
        expect(read(dir, 'documentation/Competitor-Features.md')).toBe(competitors);
        expect(read(dir, 'THIRD-PARTY-NOTICES.md')).toBe(notices);
        expect(planBrand(dir)).toEqual([]);
    });

    it('only the first line of a documentation file changes', () => {
        const dir = makeFixture(overrides);
        const before = read(dir, 'documentation/Publishing-Plan.md').split('\n');
        run(dir, '--write');
        const after = read(dir, 'documentation/Publishing-Plan.md').split('\n');
        expect(after.slice(1)).toEqual(before.slice(1));
        expect(after[0]).not.toBe(before[0]);
    });

    it('formatPlan reports "No changes" for an empty plan', () => {
        expect(formatPlan([])).toContain('No changes');
    });

    it('rejects unknown arguments and prints help', () => {
        const dir = makeFixture();
        expect(run(dir, '--bogus').status).toBe(2);
        const h = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'apply-brand.mjs'), '--help'], { encoding: 'utf8' });
        expect(h.status).toBe(0);
        expect(h.stdout).toContain('Usage');
    });

    it('fails clearly without a config', () => {
        const dir = makeFixture();
        writeFileSync(join(dir, 'brand.config.json'), '{ not json');
        const r = run(dir);
        expect(r.status).toBe(2);
        expect(r.stderr).toContain('apply-brand failed');
    });

    it('setConfig helper keeps JSON valid', () => {
        const dir = makeFixture();
        setConfig(dir, { copyrightYear: '2030' });
        expect(JSON.parse(read(dir, 'brand.config.json')).copyrightYear).toBe('2030');
    });
});
