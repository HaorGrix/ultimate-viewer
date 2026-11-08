import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const R = createRequire(import.meta.url)('../src/webview/pageRaster.js');

describe('page image document', () => {
    it('wraps the page in a foreignObject of the page size', () => {
        const svg = R.svgDocument('<div xmlns="http://www.w3.org/1999/xhtml">x</div>', 793, 1122);
        expect(svg).toContain('width="793" height="1122" viewBox="0 0 793 1122"');
        expect(svg).toContain('<foreignObject x="0" y="0" width="793" height="1122">');
    });
});

describe('references that need a fetch', () => {
    it('lists every url() that is not a data URI or a fragment', () => {
        const css = '@font-face{src:url(blob:vscode-webview://x/1)}a{background:url("https://e.example/a.png")}b{background:url(data:image/png;base64,AAAA)}c{fill:url(#g)}';
        expect(R.externalUrls(css)).toEqual(['blob:vscode-webview://x/1', 'https://e.example/a.png']);
    });
    it('removes remote urls and keeps data URIs when CSS is made self-contained', async () => {
        const win = { fetch: async () => { throw new Error('offline'); } };
        const out = await R.inlineCssUrls(win, 'a{background:url(https://e.example/a.png)}b{background:url(data:image/png;base64,AAAA)}');
        expect(out).toContain('a{background:none}');
        expect(out).toContain('url(data:image/png;base64,AAAA)');
    });
});
