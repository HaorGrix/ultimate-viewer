import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const root = join(__dirname, '..');
const read = (relative: string): string => readFileSync(join(root, relative), 'utf8');
const i18n = createRequire(__filename)('../src/webview/i18n.js') as { DICTIONARY: { bn: Record<string, string> } };
const bundle = JSON.parse(read('l10n/bundle.l10n.bn.json')) as Record<string, string>;

/** Every string literal passed to a function named `t` or `l10n.t` in the source. Escaped quotes are unescaped. */
function literals(source: string, quote: "'" | '"'): string[] {
    const found: string[] = [];
    const pattern = quote === "'" ? /\bt\('((?:[^'\\]|\\.)*)'/g : /\bt\("((?:[^"\\]|\\.)*)"/g;
    for (const match of source.matchAll(pattern)) found.push(match[1].replace(/\\(.)/g, '$1'));
    return found;
}

describe('Ask AI interface strings have Bengali', () => {
    const toolbar = read('src/webview/aiToolbar.js');
    const keys = new Set([...literals(toolbar, "'"), ...Array.from(toolbar.matchAll(/label: '([^']+)'/g)).map((m) => m[1])]);
    it('finds the strings it checks', () => {
        expect(keys.size).toBeGreaterThan(20);
    });
    it.each(Array.from(keys))('page string %j', (key) => {
        expect(i18n.DICTIONARY.bn[key], `missing Bengali for ${key}`).toBeTruthy();
    });
});

describe('Ask AI host messages have Bengali', () => {
    const files = ['src/ai/transports.ts', 'src/ai/bridge.ts'];
    const keys = new Set(files.flatMap((f) => [...literals(read(f), "'"), ...literals(read(f), '"')]).filter((k) => k.length > 3));
    it('finds the strings it checks', () => {
        expect(keys.size).toBeGreaterThan(8);
    });
    it.each(Array.from(keys))('host string %j', (key) => {
        expect(bundle[key], `missing Bengali for ${key}`).toBeTruthy();
    });
    it('keeps the placeholders of the English text', () => {
        for (const key of keys) {
            const placeholders = (text: string): string[] => (text.match(/\{\d+\}/g) ?? []).sort();
            expect(placeholders(bundle[key]), key).toEqual(placeholders(key));
        }
    });
});

describe('package strings', () => {
    const en = JSON.parse(read('package.nls.json')) as Record<string, string>;
    const bn = JSON.parse(read('package.nls.bn.json')) as Record<string, string>;
    it.each(Object.keys(en).filter((k) => k.includes('.ai.') || k.includes('Ai')))('%s has Bengali', (key) => {
        expect(bn[key]).toBeTruthy();
    });
});
