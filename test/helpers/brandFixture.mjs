// Builds a throw-away project tree for the brand and release script tests: copies the files the brand scripts touch
// from the real repository into a temp folder and writes a brand.config.json whose values equal the current tree.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const data = JSON.parse(readFileSync(join(repoRoot, 'scripts', 'data', 'brand-files.json'), 'utf8'));
const EXTRA = ['LICENSE', 'SECURITY.md', 'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'CHANGELOG.md', 'icon.png', 'package.nls.json', 'package.nls.bn.json', '.github/CODEOWNERS', '.github/ISSUE_TEMPLATE/config.yml', 'documentation/Competitor-Features.md', 'THIRD-PARTY-NOTICES.md'];

export function copyFiles(to, files) {
    for (const f of files) {
        if (!existsSync(join(repoRoot, f))) continue;
        mkdirSync(dirname(join(to, f)), { recursive: true });
        cpSync(join(repoRoot, f), join(to, f));
    }
}

/** A config equal to the current tree but with real-looking values in place of the owner placeholders. */
export function currentConfig(overrides = {}) {
    const cfg = JSON.parse(readFileSync(join(repoRoot, 'brand.config.json'), 'utf8'));
    return { ...cfg, copyrightHolder: 'musfiqurtuhin', securityEmail: 'security@example.org', conductEmail: 'conduct@example.org', codeowner: '@example-org/maintainers', ...overrides };
}

export function makeFixture(overrides = {}) {
    const dir = mkdtempSync(join(tmpdir(), 'uv-brand-'));
    copyFiles(dir, [...data.phraseFiles, ...data.docHeaderFiles, ...EXTRA]);
    writeFileSync(join(dir, 'brand.config.json'), `${JSON.stringify(currentConfig(overrides), null, 2)}\n`);
    return dir;
}

export function setConfig(dir, overrides) {
    const file = join(dir, 'brand.config.json');
    writeFileSync(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...overrides }, null, 2)}\n`);
}
