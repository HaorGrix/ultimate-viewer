import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-expect-error plain ESM script helpers without type declarations
import { makeFixture, setConfig, repoRoot } from './helpers/brandFixture.mjs';
// @ts-expect-error plain ESM script helpers without type declarations
import { checkBrand, findUnlistedNameUses, transformReadmeImages, titleOf } from '../scripts/lib/brandCore.mjs';

let base = '';
const apply = (dir: string) => spawnSync(process.execPath, [join(repoRoot, 'scripts', 'apply-brand.mjs'), '--root', dir, '--write'], { encoding: 'utf8' });
function copy(): string {
    const dir = mkdtempSync(join(tmpdir(), 'uv-verify-'));
    cpSync(base, dir, { recursive: true });
    return dir;
}
const errorsOf = (dir: string): string[] => checkBrand(dir);
const has = (errors: string[], text: string) => errors.some((e) => e.includes(text));

beforeAll(() => {
    base = makeFixture();
    expect(apply(base).status).toBe(0);
});

describe('verify-brand', () => {
    it('passes for a fully configured tree', () => {
        expect(errorsOf(copy())).toEqual([]);
    });

    it('fails on the placeholders of the owner fields', () => {
        const dir = copy();
        setConfig(dir, { copyrightHolder: 'COPYRIGHT HOLDER (set before release)', securityEmail: 'SECURITY EMAIL (set before release)', conductEmail: 'CONDUCT EMAIL (set before release)', codeowner: 'CODEOWNER HANDLE (set before release)' });
        const errors = checkBrand(dir) as string[];
        expect(has(errors, 'copyrightHolder is still a placeholder')).toBe(true);
        expect(has(errors, 'securityEmail is still a placeholder')).toBe(true);
        expect(has(errors, 'conductEmail is still a placeholder')).toBe(true);
        expect(has(errors, 'codeowner is still a placeholder')).toBe(true);
    });

    it('fails on an empty licence or an invalid SPDX id', () => {
        const a = copy();
        setConfig(a, { license: '' });
        expect(has(errorsOf(a), 'license is empty')).toBe(true);
        const b = copy();
        setConfig(b, { license: 'MIT-ish' });
        expect(has(errorsOf(b), 'not a recognised SPDX id')).toBe(true);
        const c = copy();
        setConfig(c, { license: 'GPL-3.0-only' });
        expect(has(errorsOf(c), 'has no template')).toBe(true);
    });

    it('fails when the packaged publisher does not match the configured namespace', () => {
        const dir = copy();
        setConfig(dir, { publisher: { vscodeMarketplace: 'someoneelse', openVsx: 'musfiqurtuhin' } });
        expect(has(errorsOf(dir), 'does not equal publisher.vscodeMarketplace')).toBe(true);
    });

    it('fails when LICENSE text does not match the id and holder', () => {
        const dir = copy();
        writeFileSync(join(dir, 'LICENSE'), 'All rights reserved.\n');
        expect(has(errorsOf(dir), 'LICENSE text does not match')).toBe(true);
        rmSync(join(dir, 'LICENSE'));
        expect(has(errorsOf(dir), 'LICENSE is missing')).toBe(true);
    });

    it('fails on more than 30 keywords and on duplicates', () => {
        const dir = copy();
        setConfig(dir, { keywords: Array.from({ length: 31 }, (_, i) => `k${i}`) });
        expect(has(errorsOf(dir), 'allows 30')).toBe(true);
        setConfig(dir, { keywords: ['a', 'A'] });
        expect(has(errorsOf(dir), 'duplicates')).toBe(true);
    });

    it('fails on an SVG, missing, JPEG or tiny icon', () => {
        const svg = copy();
        setConfig(svg, { icon: 'icon.svg' });
        expect(has(errorsOf(svg), 'not SVG')).toBe(true);
        const missing = copy();
        setConfig(missing, { icon: 'nope.png' });
        expect(has(errorsOf(missing), 'does not exist')).toBe(true);
        const jpeg = copy();
        writeFileSync(join(jpeg, 'icon.png'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]));
        expect(has(errorsOf(jpeg), 'not a PNG')).toBe(true);
        const tiny = copy();
        const png = Buffer.alloc(33);
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png);
        png.writeUInt32BE(64, 16);
        png.writeUInt32BE(64, 20);
        writeFileSync(join(tiny, 'icon.png'), png);
        expect(has(errorsOf(tiny), '128 x 128')).toBe(true);
    });

    it('fails on README images that are SVG or cannot be made https', () => {
        const svg = copy();
        writeFileSync(join(svg, 'README.md'), '# Ultimate Viewer\n![x](https://example.org/a.svg)\n');
        expect(has(errorsOf(svg), 'SVG')).toBe(true);
        const http = copy();
        writeFileSync(join(http, 'README.md'), '# Ultimate Viewer\n![x](http://example.org/a.png)\n');
        expect(has(errorsOf(http), 'not https')).toBe(true);
    });

    it('turns relative README images into raw GitHub https URLs', () => {
        const out = transformReadmeImages('![a](images/a.png) ![b](https://x.org/b.png)', 'https://github.com/Org/Repo.git');
        expect(out).toBe('![a](https://raw.githubusercontent.com/Org/Repo/HEAD/images/a.png) ![b](https://x.org/b.png)');
    });

    it('fails on a long display name and on a well-known extension name', () => {
        const long = copy();
        setConfig(long, { displayName: `Nimbus Viewer: ${'x'.repeat(60)}` });
        expect(has(errorsOf(long), 'keep it at 60')).toBe(true);
        const clash = copy();
        setConfig(clash, { productName: 'Excel Viewer', displayName: 'Excel Viewer: files' });
        const errors = errorsOf(clash);
        expect(has(errors, 'well-known extension name')).toBe(true);
        expect(titleOf('A: b')).toBe('A');
    });

    it('fails when the tree does not match the config until apply-brand runs', () => {
        const dir = copy();
        setConfig(dir, { productName: 'Nimbus Viewer', displayName: 'Nimbus Viewer: files' });
        expect(has(errorsOf(dir), 'run node scripts/apply-brand.mjs --write')).toBe(true);
        expect(apply(dir).status).toBe(0);
        expect(errorsOf(dir)).toEqual([]);
    });

    it('fails on a bad contact and when SECURITY.md drifts', () => {
        const dir = copy();
        setConfig(dir, { securityEmail: 'not-an-email' });
        expect(has(errorsOf(dir), 'not an email address')).toBe(true);
        setConfig(dir, { securityEmail: 'other@example.org' });
        expect(has(errorsOf(dir), 'SECURITY.md contact differs')).toBe(true);
    });

    it('prints failures with exit code 1 from the command line', () => {
        const dir = copy();
        setConfig(dir, { copyrightHolder: 'COPYRIGHT HOLDER (set before release)' });
        const r = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'verify-brand.mjs'), '--root', dir], { encoding: 'utf8' });
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('copyrightHolder is still a placeholder');
        const ok = spawnSync(process.execPath, [join(repoRoot, 'scripts', 'verify-brand.mjs'), '--root', base], { encoding: 'utf8' });
        expect(ok.status).toBe(0);
    });
});

describe('product name in shipped sources', () => {
    it('appears only in files that apply-brand knows about', () => {
        expect(findUnlistedNameUses(repoRoot)).toEqual([]);
    });

    it('detects a file outside the allow-list', () => {
        const dir = copy();
        writeFileSync(join(dir, 'src', 'rogue.ts'), "export const x = 'FileGrix';\n");
        expect(findUnlistedNameUses(dir)).toEqual(['src/rogue.ts']);
    });

    it('config readable as JSON in the real repository', () => {
        expect(JSON.parse(readFileSync(join(repoRoot, 'brand.config.json'), 'utf8')).publisher).toEqual({ vscodeMarketplace: 'haorgrix', openVsx: 'musfiqurtuhin' });
    });
});
