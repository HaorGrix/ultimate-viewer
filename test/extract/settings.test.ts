import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { buildSync } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, limitsFromSettings } from '../../src/extract/limits';

const ROOT = join(__dirname, '..', '..');
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { contributes: { configuration: { properties: Record<string, { default: unknown; description: string; minimum?: number; maximum?: number }> } } };
const nls = JSON.parse(readFileSync(join(ROOT, 'package.nls.json'), 'utf8')) as Record<string, string>;
const bn = JSON.parse(readFileSync(join(ROOT, 'package.nls.bn.json'), 'utf8')) as Record<string, string>;
const props = pkg.contributes.configuration.properties;
const keys = Object.keys(props).filter((k) => k.startsWith('ultimateViewer.extract.'));

describe('extraction settings', () => {
    it('declares exactly the three documented settings', () => {
        expect(keys.sort()).toEqual(['ultimateViewer.extract.includeComments', 'ultimateViewer.extract.maxCharacters', 'ultimateViewer.extract.timeoutSeconds']);
    });

    it('defaults match the core limits', () => {
        expect(props['ultimateViewer.extract.maxCharacters'].default).toBe(DEFAULT_LIMITS.maxCharacters);
        expect(props['ultimateViewer.extract.timeoutSeconds'].default).toBe(DEFAULT_LIMITS.timeoutMs / 1000);
        expect(props['ultimateViewer.extract.includeComments'].default).toBe(true);
        expect(limitsFromSettings({}).limits).toEqual(DEFAULT_LIMITS);
    });

    it('setting bounds never exceed what the core accepts', () => {
        const { limits } = limitsFromSettings({ maxCharacters: props['ultimateViewer.extract.maxCharacters'].maximum, timeoutSeconds: props['ultimateViewer.extract.timeoutSeconds'].maximum });
        expect(limits.maxCharacters).toBe(props['ultimateViewer.extract.maxCharacters'].maximum);
        expect(limits.timeoutMs).toBe((props['ultimateViewer.extract.timeoutSeconds'].maximum as number) * 1000);
    });

    it.each(keys)('%s has an English and a Bengali description', (key) => {
        const ref = /^%(.+)%$/.exec(props[key].description);
        expect(ref, `${key} description must be an nls reference`).not.toBeNull();
        const id = (ref as RegExpExecArray)[1];
        expect(nls[id]).toMatch(/\w{5}/);
        expect(bn[id]).toMatch(/[ঀ-৿]{3}/);
    });
});

describe('web build exclusion', () => {
    it('no shared source file imports the Node-only extraction module', () => {
        const offenders: string[] = [];
        const walk = (dir: string): void => {
            for (const f of readdirSync(dir)) {
                const p = join(dir, f);
                if (statSync(p).isDirectory()) { if (!['extract', 'webview', 'agent', 'mcp'].some((d) => p.endsWith(join('src', d)))) walk(p); } else if (p.endsWith('.ts') && /from '\.\/extract|from '\.\.\/extract|extract\/index/.test(readFileSync(p, 'utf8'))) offenders.push(p);
            }
        };
        walk(join(ROOT, 'src'));
        expect(offenders).toEqual([]);
    });

    it('the web bundle contains no worker or Node extraction code', () => {
        const out = buildSync({ entryPoints: [join(ROOT, 'src', 'extension.ts')], bundle: true, format: 'cjs', platform: 'browser', write: false, external: ['vscode', 'crypto', 'fs/promises', 'os', 'path'], target: 'es2020', logLevel: 'error' });
        const text = out.outputFiles[0].text;
        expect(text).not.toMatch(/worker_threads|ExtractService|extractors\/pdf|inflateRawSync/);
    });
});
