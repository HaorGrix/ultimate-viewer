import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';

const dir = join(import.meta.dirname, '..', 'src', 'webview');
const read = (...p) => readFileSync(join(dir, ...p), 'utf8');

/** Boots the real viewer.js in jsdom, with the libraries the tested formats need. */
function boot() {
    const dom = new JSDOM(`<!DOCTYPE html><html>${read('body.html')}</body></html>`, {
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    });
    const { window } = dom;
    const sent = [];
    window.acquireVsCodeApi = () => ({ postMessage: (m) => sent.push(m) });
    window.TextEncoder = TextEncoder;
    window.TextDecoder = TextDecoder;
    for (const lib of ['jszip.min.js', 'marked.min.js', 'purify.min.js']) window.eval(read('libs', lib));
    window.eval(read('md.js'));
    window.eval(read('theme.js'));
    window.eval(read('i18n.js'));
    window.eval(read('a11y.js'));
    window.eval(read('registry.js'));
    window.eval(read('pdfView.js'));
    window.eval(read('imageView.js'));
    window.eval(read('formats.js'));
    window.eval(read('docView.js'));
    window.eval(read('fallbackView.js'));
    window.eval(read('pptxView.js'));
    window.eval(read('cellModel.js'));
    window.eval(read('sheetIO.js'));
    window.eval(read('sheetHistory.js'));
    window.eval(read('sheetGrid.js'));
    window.eval(read('spreadsheetView.js'));
    window.eval(read('textHistory.js'));
    window.eval(read('markdownView.js'));
    window.eval(read('docxEditView.js'));
    window.eval(read('zipView.js'));
    window.eval(read('mediaView.js'));
    window.eval(read('builtinViewers.js'));
    window.eval(read('session.js'));
    window.eval(read('viewer.js'));
    const init = (fileName, bytes) => window.dispatchEvent(new window.MessageEvent('message', {
        data: { type: 'init', fileName, fileExtension: fileName.split('.').pop(), fileBase64: Buffer.from(bytes).toString('base64') },
    }));
    return { window, sent, init };
}

const settle = () => new Promise((r) => setTimeout(r, 50));

describe('viewer.js in a DOM', () => {
    it('announces readiness to the host', () => {
        expect(boot().sent).toContainEqual({ type: 'ready' });
    });

    it('renders Markdown with heading ids and removes active content', async () => {
        const { window, init } = boot();
        init('doc.md', '# Intro\n\n[jump](#intro)\n\n<img src=x onerror="window.pwned=1">\n\n<script>window.pwned=1</script>');
        await settle();
        const html = window.document.getElementById('markdown-container').innerHTML;
        expect(html).toContain('id="user-content-intro"');
        expect(html).not.toMatch(/onerror|<script/i);
        expect(window.pwned).toBeUndefined();
    });

    it('also treats .markdown files as Markdown', async () => {
        const { window, init } = boot();
        init('doc.markdown', '## Hello');
        await settle();
        expect(window.document.getElementById('markdown-container').innerHTML).toContain('Hello');
    });

    it('shows hostile ZIP entry names as text, not markup', async () => {
        const { window, init } = boot();
        const zip = new JSZip();
        zip.file('<img src=x onerror="window.pwned=1">.txt', 'hi');
        zip.file('<b>dir</b>/inner.txt', 'hi');
        init('a.zip', await zip.generateAsync({ type: 'uint8array' }));
        await settle();
        const tree = window.document.getElementById('zip-tree');
        expect(tree.querySelector('img')).toBeNull();
        expect(tree.querySelector('b')).toBeNull();
        expect(tree.textContent).toContain('<img src=x');
        expect(window.pwned).toBeUndefined();
    });

    it('accepts binary file bytes as well as base64', async () => {
        const { window } = boot();
        window.dispatchEvent(new window.MessageEvent('message', {
            data: { type: 'init', fileName: 'b.md', fileExtension: 'md', fileBytes: new window.Uint8Array(Buffer.from('# Binary')) },
        }));
        await settle();
        expect(window.document.getElementById('markdown-container').innerHTML).toContain('Binary');
    });

    it('names every icon-only button and marks landmarks', async () => {
        const { window, init } = boot();
        init('doc.md', '# x');
        await settle();
        const unnamed = Array.from(window.document.querySelectorAll('button')).filter(
            (b) => !(b.textContent || '').trim() && !b.getAttribute('aria-label'),
        );
        expect(unnamed.map((b) => b.id)).toEqual([]);
        expect(window.document.querySelector('#viewer-header').getAttribute('role')).toBe('banner');
        expect(window.document.querySelector('#spreadsheet-toolbar').getAttribute('role')).toBe('toolbar');
    });

    it('translates the interface to Bengali when asked', async () => {
        const { window } = boot();
        window.dispatchEvent(new window.MessageEvent('message', {
            data: { type: 'init', fileName: 'b.md', fileExtension: 'md', language: 'bn', fileBytes: new window.Uint8Array(Buffer.from('# x')) },
        }));
        await settle();
        expect(window.document.documentElement.lang).toBe('bn');
        expect(window.document.getElementById('global-tb-save').title).toBe('নথি সংরক্ষণ করুন');
        expect(window.document.getElementById('global-tb-save').textContent).toBe('সংরক্ষণ');
    });

    it('hides edit controls in read-only mode', async () => {
        const { window } = boot();
        window.dispatchEvent(new window.MessageEvent('message', {
            data: { type: 'init', fileName: 'r.md', fileExtension: 'md', readOnly: true, fileBase64: Buffer.from('# x').toString('base64') },
        }));
        await settle();
        expect(window.document.getElementById('global-tb-edit').classList.contains('hidden')).toBe(true);
        expect(window.document.getElementById('global-tb-save').classList.contains('hidden')).toBe(true);
    });
});
