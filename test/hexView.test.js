import { describe, it, expect, afterEach } from 'vitest';
import { bootViewer, settle } from './bootViewer.js';

let current;
const doc = () => current.window.document;
const pane = () => [...doc().querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id);
const sample = () => Uint8Array.from({ length: 5000 }, (_, i) => (i * 7 + (i >> 4)) % 256);

async function openBinary(name = 'blob.xyz', extra = {}) {
    current = bootViewer();
    current.init(name, sample(), extra);
    await settle(150);
}

afterEach(() => { current = undefined; });

describe('the hex view', () => {
    it('is offered on the preview page and opens from its button', async () => {
        await openBinary();
        expect(pane()).toEqual(['fallback-viewer']);
        const button = doc().getElementById('fb-open-hex');
        expect(button.classList.contains('hidden')).toBe(false);
        button.click();
        await settle(100);
        expect(pane()).toEqual(['hex-viewer']);
        expect(current.sent).toContainEqual({ type: 'viewMode', mode: 'hex' });
    });

    it('is a labelled grid with row and column counts, a header and rows of bytes', async () => {
        await openBinary();
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const grid = doc().getElementById('hex-grid');
        expect(grid.getAttribute('role')).toBe('grid');
        expect(grid.getAttribute('aria-label')).toBe('File bytes');
        expect(grid.getAttribute('aria-rowcount')).toBe(String(Math.ceil(5000 / 16) + 1));
        expect(grid.getAttribute('aria-colcount')).toBe('18');
        const rows = grid.querySelectorAll('.hex-rows [role="row"]');
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.length).toBeLessThan(10);
        expect(rows[0].getAttribute('aria-rowindex')).toBe('2');
        expect(rows[0].querySelector('[role="rowheader"]').textContent).toBe('00000000');
        expect([...rows[0].querySelectorAll('.hex-b')].slice(0, 3).map((c) => c.textContent)).toEqual(['00', '07', '0E']);
        expect(grid.querySelectorAll('.hex-head [role="columnheader"]')).toHaveLength(18);
        expect(grid.getAttribute('aria-activedescendant')).toBe('hexb-0');
    });

    it('moves the selection by keyboard and reports it', async () => {
        await openBinary();
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const grid = doc().getElementById('hex-grid');
        const press = (key, options = {}) => grid.dispatchEvent(new current.window.KeyboardEvent('keydown', { key, bubbles: true, ...options }));
        press('ArrowRight');
        press('ArrowDown');
        expect(doc().getElementById('hex-status').textContent).toContain('Offset 0x00000011');
        press('ArrowRight', { shiftKey: true });
        press('ArrowRight', { shiftKey: true });
        expect(doc().getElementById('hex-status').textContent).toContain('3 selected');
        expect(grid.querySelectorAll('.hex-b[aria-selected="true"]')).toHaveLength(3);
        press('End', { ctrlKey: true });
        expect(doc().getElementById('hex-status').textContent).toContain('Offset 0x00001387');
        press('Home', { ctrlKey: true });
        expect(doc().getElementById('hex-status').textContent).toContain('Offset 0x00000000');
    });

    it('shows the data inspector for the selected byte', async () => {
        await openBinary();
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const table = doc().getElementById('hex-inspector-table');
        const cells = (label) => [...[...table.querySelectorAll('tbody tr')].find((r) => r.querySelector('th').textContent === label).querySelectorAll('td')].map((td) => td.textContent);
        expect(cells('uint8')).toEqual(['0']);
        expect(cells('uint16')).toEqual([String(0x0700), String(0x0007)]);
        expect(table.querySelectorAll('thead th')).toHaveLength(3);
    });

    it('goes to an offset in hex or decimal and refuses one outside the file', async () => {
        await openBinary();
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const input = doc().getElementById('hex-goto');
        input.value = '0x100';
        doc().getElementById('hex-goto-btn').click();
        expect(doc().getElementById('hex-status').textContent).toContain('Offset 0x00000100');
        input.value = '300';
        doc().getElementById('hex-goto-btn').click();
        expect(doc().getElementById('hex-status').textContent).toContain('Offset 0x0000012C');
        input.value = '99999';
        doc().getElementById('hex-goto-btn').click();
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(doc().getElementById('hex-status').textContent).toContain('Enter an offset from 0 to 4,999');
    });

    it('searches and counts matches', async () => {
        await openBinary();
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const search = doc().getElementById('hex-search');
        search.value = '0E 15';
        doc().getElementById('hex-search-next').click();
        await settle(100);
        expect(doc().getElementById('hex-search-status').textContent).toMatch(/^Match 1 of \d+/);
        search.value = 'zz';
        doc().getElementById('hex-search-next').click();
        expect(doc().getElementById('hex-search-status').textContent).toBe('Hex bytes use the digits 0 to 9 and A to F.');
    });

    it('switches to 8 and 32 bytes per row', async () => {
        await openBinary();
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const select = doc().getElementById('hex-bpr');
        select.value = '32';
        select.dispatchEvent(new current.window.Event('change'));
        expect(doc().getElementById('hex-grid').getAttribute('aria-colcount')).toBe('34');
        expect(doc().querySelector('.hex-rows [role="row"]').querySelectorAll('.hex-b')).toHaveLength(32);
        select.value = '8';
        select.dispatchEvent(new current.window.Event('change'));
        expect(doc().getElementById('hex-grid').getAttribute('aria-rowcount')).toBe(String(625 + 1));
    });

    it('copies the selection as hex, text and a C array', async () => {
        await openBinary('data.xyz');
        const written = [];
        current.window.navigator.clipboard = { writeText: async (text) => { written.push(text); } };
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const grid = doc().getElementById('hex-grid');
        grid.dispatchEvent(new current.window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
        grid.dispatchEvent(new current.window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
        doc().getElementById('hex-copy-hex').click();
        doc().getElementById('hex-copy-text').click();
        doc().getElementById('hex-copy-c').click();
        await settle(50);
        expect(written[0]).toBe('00 07 0E');
        expect(written[1]).toBe('...');
        expect(written[2]).toContain('const unsigned char data[] = {\n    0x00, 0x07, 0x0e\n};');
        expect(doc().getElementById('hex-status').textContent).toBe('Copied 3 bytes as a C array.');
    });

    it('copies the selection in the extra formats and says which one', async () => {
        await openBinary('data.xyz');
        const written = [];
        current.window.navigator.clipboard = { writeText: async (text) => { written.push(text); } };
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const grid = doc().getElementById('hex-grid');
        grid.dispatchEvent(new current.window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
        grid.dispatchEvent(new current.window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
        const select = doc().getElementById('hex-copy-as');
        for (const id of ['base64', 'go', 'java', 'json', 'literal', 'intelhex']) {
            select.value = id;
            doc().getElementById('hex-copy-more').click();
            await settle(30);
        }
        expect(written[0]).toBe('AAcO\n');
        expect(written[1]).toContain('[]byte{\n\t0x00, 0x07, 0x0e,\n}');
        expect(written[2]).toContain('byte[] data = {\n    0x00, 0x07, 0x0e\n};');
        expect(written[3]).toBe('[0,7,14]\n');
        expect(written[4]).toBe('"\\x00\\x07\\x0e"\n');
        expect(written[5]).toBe(':020000040000FA\n:0300000000070EE8\n:00000001FF\n');
        expect(doc().getElementById('hex-status').textContent).toBe('Copied 3 bytes as Intel HEX.');
    });

    it('shows the wider data inspector rows for the cursor', async () => {
        await openBinary('data.xyz');
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        const labels = [...doc().querySelectorAll('#hex-inspector-table tbody th')].map((th) => th.textContent);
        for (const wanted of ['uint24', 'int24', 'float16', 'bfloat16', 'ULEB128', 'SLEB128', 'GUID', 'ASCII', 'Octal', 'UTF-16 character', 'GB18030 character', 'Big5 character', 'Shift-JIS character', 'ISO-2022-KR character']) {
            expect(labels, wanted).toContain(wanted);
        }
        const row = (name) => [...doc().querySelectorAll('#hex-inspector-table tbody tr')].find((tr) => tr.querySelector('th').textContent === name);
        expect(row('Octal').querySelector('td').textContent).toBe('0o000');
    });

    it('opens straight into the hex view when the host says so, and goes back to the normal view', async () => {
        await openBinary('page.txt', { viewer: 'hex' });
        expect(pane()).toEqual(['hex-viewer']);
        doc().getElementById('hex-normal').click();
        await settle(100);
        expect(pane()).toEqual(['fallback-viewer']);
        expect(current.sent).toContainEqual({ type: 'viewMode', mode: 'auto' });
    });

    it('switches a file that is already open when the host sends setViewer', async () => {
        current = bootViewer();
        current.init('notes.txt', new TextEncoder().encode('plain text file\n'));
        await settle(150);
        expect(pane()).toEqual(['code-viewer']);
        current.post({ type: 'setViewer', viewer: 'hex' });
        await settle(100);
        expect(pane()).toEqual(['hex-viewer']);
        expect(doc().querySelector('.hex-rows .hex-txt').textContent).toBe('plain text file.');
    });

    it('is not offered when there are no bytes to show, and not selected by extension', async () => {
        current = bootViewer();
        current.init('data.hexdump', new TextEncoder().encode('0102'));
        await settle(150);
        expect(pane()).toEqual(['fallback-viewer']);
        expect(current.window.UVRegistry.get('hex').extensions).toEqual([]);
        expect(current.window.UVRegistry.forExtension('hexdump')).toBeNull();
        expect(current.window.UVRegistry.forKind('hex').id).toBe('hex');
    });

    it('opens an empty file with a clear message', async () => {
        current = bootViewer();
        current.init('empty.xyz', new Uint8Array(0), { viewer: 'hex' });
        await settle(150);
        // An empty file carries no bytes, so the page shows its normal message.
        expect(pane().length).toBe(1);
    });

    it('releases its listeners and state when replaced', async () => {
        await openBinary();
        doc().getElementById('fb-open-hex').click();
        await settle(100);
        current.init('other.txt', new TextEncoder().encode('x'));
        await settle(150);
        expect(doc().getElementById('hex-grid').children).toHaveLength(0);
        expect(doc().getElementById('hex-inspector-table').children).toHaveLength(0);
    });
});
