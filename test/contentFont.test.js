import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const F = require('../src/webview/contentFont.js');
const Core = require('../src/webview/printCore.js');
const Export = require('../src/webview/mdExport.js');
const web = join(__dirname, '..', 'src', 'webview');

describe('Content font helpers', () => {
    it('finds text the bundled font covers and ignores everything else', () => {
        expect(F.needsBundledFont('আমি বাংলায় লিখি')).toBe(true);
        expect(F.needsBundledFont('hello, world 123')).toBe(false);
        expect(F.needsBundledFont('हिन्दी')).toBe(false);
        expect(F.needsBundledFont(undefined)).toBe(false);
    });
    it('accepts only the two documented modes', () => {
        expect(F.normalizeMode('editor')).toBe('editor');
        expect(F.normalizeMode('notoSerif')).toBe('notoSerif');
        expect(F.normalizeMode('Comic Sans')).toBe('notoSerif');
        expect(F.normalizeMode(undefined)).toBe('notoSerif');
    });
    it('puts the family first once', () => {
        expect(F.withFamily('Calibri, sans-serif')).toBe('"UV Content Font", Calibri, sans-serif');
        expect(F.withFamily('"UV Content Font", Calibri')).toBe('"UV Content Font", Calibri');
        expect(F.withFamily('')).toBe('"UV Content Font"');
    });
    it('builds a font face limited to Bengali characters with swap', () => {
        const css = F.fontFaceCss('data:font/woff2;base64,AAAA');
        expect(css).toContain('unicode-range:U+0980-09FF');
        expect(css).toContain('font-display:swap');
        expect(css).toContain('font-weight:400 700');
    });
});

describe('where the content font family is used', () => {
    const stylesheet = readFileSync(join(web, 'contentFont.css'), 'utf8');
    it('declares the same unicode-range in the stylesheet and the script', () => {
        expect(stylesheet).toContain('unicode-range: ' + F.UNICODE_RANGE.replace(/,/g, ', '));
        expect(stylesheet).toContain('font-display: swap');
        expect(stylesheet).toContain('libs/fonts/NotoSerifBengali-subset.woff2');
    });
    it('is first in the print page and export stacks', () => {
        expect(Core.pageCss()).toContain('font:14px/1.5 var(--uv-content-family,"UV Content Font"),system-ui');
        expect(Core.pageCss()).toContain('font:12px/16px var(--uv-content-family,"UV Content Font"),ui-monospace');
        expect(Export.exportCss('.x')).toContain('font:16px/1.6 var(--uv-content-family,"UV Content Font"),system-ui');
    });
    it('is first in the viewer stack and the code stacks', () => {
        const viewer = readFileSync(join(web, 'viewer.css'), 'utf8');
        expect(viewer).toContain('--font-family: var(--uv-content-family), Inter');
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

describe('text in any script has a font fallback chain', () => {
    const samples = {
        Bengali: { text: 'আমি বাংলায় লিখি', families: ['Noto Sans Bengali'] },
        Arabic: { text: 'مرحبا بالعالم', families: ['Noto Sans Arabic'] },
        Hindi: { text: 'नमस्ते दुनिया', families: ['Noto Sans Devanagari'] },
        Chinese: { text: '你好，世界', families: ['PingFang SC', 'Microsoft YaHei', 'Noto Sans SC'] },
        Japanese: { text: 'こんにちは世界', families: ['Hiragino Sans', 'Yu Gothic', 'Noto Sans JP'] },
        Korean: { text: '안녕하세요 세계', families: ['Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR'] },
        Thai: { text: 'สวัสดีชาวโลก', families: ['Noto Sans Thai', 'Leelawadee UI'] },
    };
    const stacks = {
        'viewer.css': readFileSync(join(web, 'viewer.css'), 'utf8').match(/--font-family: ([^;]+);/)[1],
        'print page': Core.pageCss(),
        'HTML export': Export.exportCss('.x'),
    };

    for (const [name, stack] of Object.entries(stacks)) {
        for (const [script, sample] of Object.entries(samples)) {
            it(`${name} covers ${script}`, () => {
                expect(sample.text.length).toBeGreaterThan(0);
                for (const family of sample.families) expect(stack, family).toContain('"' + family + '"');
                expect(stack).toContain('sans-serif');
            });
        }
    }
    it('only Bengali text selects the bundled font; the other scripts fall through to the stack', () => {
        expect(F.needsBundledFont(samples.Bengali.text)).toBe(true);
        for (const script of ['Arabic', 'Hindi', 'Chinese', 'Japanese', 'Korean', 'Thai']) expect(F.needsBundledFont(samples[script].text), script).toBe(false);
    });
});
