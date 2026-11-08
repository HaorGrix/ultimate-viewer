import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const F = require('../src/webview/bengaliFont.js');
const Core = require('../src/webview/printCore.js');
const Export = require('../src/webview/mdExport.js');
const web = join(__dirname, '..', 'src', 'webview');

describe('Bengali font helpers', () => {
    it('finds Bengali text and ignores everything else', () => {
        expect(F.hasBengali('আমি বাংলায় লিখি')).toBe(true);
        expect(F.hasBengali('hello, world 123')).toBe(false);
        expect(F.hasBengali('हिन्दी')).toBe(false);
        expect(F.hasBengali(undefined)).toBe(false);
    });
    it('accepts only the two documented modes', () => {
        expect(F.normalizeMode('editor')).toBe('editor');
        expect(F.normalizeMode('notoSerif')).toBe('notoSerif');
        expect(F.normalizeMode('Comic Sans')).toBe('notoSerif');
        expect(F.normalizeMode(undefined)).toBe('notoSerif');
    });
    it('puts the family first once', () => {
        expect(F.withFamily('Calibri, sans-serif')).toBe('"UV Noto Serif Bengali", Calibri, sans-serif');
        expect(F.withFamily('"UV Noto Serif Bengali", Calibri')).toBe('"UV Noto Serif Bengali", Calibri');
        expect(F.withFamily('')).toBe('"UV Noto Serif Bengali"');
    });
    it('builds a font face limited to Bengali characters with swap', () => {
        const css = F.fontFaceCss('data:font/woff2;base64,AAAA');
        expect(css).toContain('unicode-range:U+0980-09FF');
        expect(css).toContain('font-display:swap');
        expect(css).toContain('font-weight:400 700');
    });
});

describe('where the Bengali family is used', () => {
    const stylesheet = readFileSync(join(web, 'bengaliFont.css'), 'utf8');
    it('declares the same unicode-range in the stylesheet and the script', () => {
        expect(stylesheet).toContain('unicode-range: ' + F.UNICODE_RANGE.replace(/,/g, ', '));
        expect(stylesheet).toContain('font-display: swap');
        expect(stylesheet).toContain('libs/fonts/NotoSerifBengali-subset.woff2');
    });
    it('is first in the print page and export stacks', () => {
        expect(Core.pageCss()).toContain('font:14px/1.5 var(--uv-bn-family,"UV Noto Serif Bengali"),system-ui');
        expect(Core.pageCss()).toContain('font:12px/16px var(--uv-bn-family,"UV Noto Serif Bengali"),ui-monospace');
        expect(Export.exportCss('.x')).toContain('font:16px/1.6 var(--uv-bn-family,"UV Noto Serif Bengali"),system-ui');
    });
    it('is first in the viewer stack and the code stacks', () => {
        const viewer = readFileSync(join(web, 'viewer.css'), 'utf8');
        expect(viewer).toContain('--font-family: var(--uv-bn-family), Inter');
        expect(viewer).not.toMatch(/font-family: monospace;/);
    });
});

describe('the shipped font file', () => {
    const file = join(web, 'libs', 'fonts', 'NotoSerifBengali-subset.woff2');
    it('is a WOFF2 under the size budget and matches the manifest', () => {
        const bytes = readFileSync(file);
        expect(bytes.subarray(0, 4).toString('latin1')).toBe('wOF2');
        expect(statSync(file).size).toBeLessThan(250 * 1024);
        const manifest = JSON.parse(readFileSync(join(web, 'libs', 'MANIFEST.json'), 'utf8'));
        expect(manifest.assets['fonts/NotoSerifBengali-subset.woff2'].sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
        expect(manifest.assets['fonts/NotoSerifBengali-subset.woff2'].license).toBe('OFL-1.1');
    });
});
