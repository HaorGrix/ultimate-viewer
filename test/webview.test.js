import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { bootViewer as boot, settle } from './bootViewer.js';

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
