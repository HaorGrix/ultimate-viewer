import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { bootViewer, settle } from './bootViewer.js';

const require = createRequire(import.meta.url);
const ExcelJS = require('../src/webview/libs/exceljs.min.js');

const SHEET_LIBS = ['exceljs.min.js', 'xlsx.full.min.js'];
const savedBytes = (sent) => sent.filter((m) => m.type === 'save').map((m) => Buffer.from(m.data));

function chunked(post, id, fileName, bytes, size, extra = {}) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.subarray(i, i + size));
    post({ type: 'initStart', id, total: bytes.length, chunks: chunks.length, fileName, fileExtension: fileName.split('.').pop(), ...extra });
    chunks.forEach((c, index) => post({ type: 'initChunk', id, index, base64: Buffer.from(c).toString('base64') }));
    post({ type: 'initEnd', id });
}

describe('chunked init in the shell', () => {
    it('shows a file sent in chunks exactly like a single init', async () => {
        const text = '# Chunked\n\n' + 'paragraph '.repeat(5000);
        const bytes = new TextEncoder().encode(text);
        const one = bootViewer();
        one.init('doc.md', bytes);
        await settle();
        const many = bootViewer();
        chunked(many.post, 'a1', 'doc.md', bytes, 7000);
        await settle();
        const html = (w) => w.document.getElementById('markdown-container').innerHTML;
        expect(html(many.window)).toBe(html(one.window));
        expect(html(many.window)).toContain('Chunked');
        expect(many.sent).toContainEqual({ type: 'rendered' });
        expect(many.window.document.getElementById('file-name-title').textContent).toBe('doc.md');
    });

    it('keeps the single init message working', async () => {
        const { window, init, sent } = bootViewer();
        init('one.md', new TextEncoder().encode('# Single'));
        await settle();
        expect(window.document.getElementById('markdown-container').innerHTML).toContain('Single');
        expect(sent).toContainEqual({ type: 'rendered' });
    });

    it('applies the settings carried by initStart (the interface stays English for any editor language)', async () => {
        const { window, post } = bootViewer();
        chunked(post, 'b', 'r.md', new TextEncoder().encode('# x'), 100, { readOnly: true, language: 'bn' });
        await settle();
        expect(window.document.documentElement.lang).toBe('en');
        expect(window.document.getElementById('global-tb-save').classList.contains('hidden')).toBe(true);
    });

    it('shows the fallback page when a chunk is missing, and ignores a late chunk of an abandoned file', async () => {
        const { window, post, sent } = bootViewer();
        post({ type: 'initStart', id: 'bad', total: 20, chunks: 2, fileName: 'x.md', fileExtension: 'md' });
        post({ type: 'initChunk', id: 'bad', index: 1, base64: 'AAAA' });
        await settle();
        expect(window.document.getElementById('fallback-viewer').classList.contains('hidden')).toBe(false);

        const ok = bootViewer();
        post({ type: 'initStart', id: 'old', total: 3, chunks: 1, fileName: 'x.md', fileExtension: 'md' });
        chunked(ok.post, 'new', 'y.md', new TextEncoder().encode('# New'), 100);
        ok.post({ type: 'initChunk', id: 'old', index: 0, base64: 'AAAA' });
        await settle();
        expect(ok.window.document.getElementById('markdown-container').innerHTML).toContain('New');
        expect(sent.filter((m) => m.type === 'rendered')).toHaveLength(0);
    });
});

describe('remembered position', () => {
    it('saves the position through setState and restores it for the same file', async () => {
        const states = [];
        let stored = null;
        const api = { getState: () => stored, setState: (s) => { states.push(s); stored = s; } };
        const first = bootViewer({ api });
        first.init('doc.md', new TextEncoder().encode('# Top\n\n' + 'line\n\n'.repeat(500)));
        await settle();
        const wrapper = first.window.document.getElementById('markdown-body-wrapper');
        wrapper.scrollTop = 300;
        first.window.dispatchEvent(new first.window.Event('pagehide'));
        expect(states.at(-1)).toMatchObject({ v: 1, name: 'doc.md' });
        expect(states.at(-1).scroll['markdown-body-wrapper'].top).toBe(300);

        const second = bootViewer({ api });
        second.init('doc.md', new TextEncoder().encode('# Top\n\n' + 'line\n\n'.repeat(500)));
        await settle();
        expect(second.window.document.getElementById('markdown-body-wrapper').scrollTop).toBe(300);

        const other = bootViewer({ api });
        other.init('else.md', new TextEncoder().encode('# Other'));
        await settle();
        expect(other.window.document.getElementById('markdown-body-wrapper').scrollTop).toBe(0);
    });

    it('prefers the state the host sends in init', async () => {
        const api = { getState: () => ({ v: 1, name: 'doc.md', viewer: null, scroll: { 'markdown-body-wrapper': { top: 11, left: 0 } } }), setState: () => undefined };
        const { window, init } = bootViewer({ api });
        init('doc.md', new TextEncoder().encode('# x'), { state: { v: 1, name: 'doc.md', viewer: null, scroll: { 'markdown-body-wrapper': { top: 77, left: 0 } } } });
        await settle();
        expect(window.document.getElementById('markdown-body-wrapper').scrollTop).toBe(77);
    });
});

describe('requestSave', () => {
    it('answers every time with the same bytes and never changes the document', async () => {
        const { sent, init, post } = bootViewer();
        init('doc.md', new TextEncoder().encode('# Same\r\n'));
        await settle();
        post({ type: 'requestSave' });
        post({ type: 'requestSave' });
        await settle();
        const [a, b] = savedBytes(sent);
        expect(a.toString()).toBe('# Same\r\n');
        expect(b.equals(a)).toBe(true);
        expect(sent.filter((m) => m.type === 'contentChanged')).toHaveLength(0);
    });
});

describe('registry dispatch', () => {
    it('opens every built-in kind through the registry', async () => {
        const { window } = bootViewer();
        const ids = window.UVRegistry.all().map((e) => e.id).sort();
        for (const id of ['archive', 'code', 'data', 'documents', 'docx', 'drawio', 'font', 'hex', 'icns', 'image', 'markdown', 'media', 'notebook', 'pdf', 'pptx', 'psd', 'spreadsheet', 'sqlite', 'tiff']) expect(ids, id).toContain(id);
        expect(new Set(ids).size).toBe(ids.length);
        for (const kind of ['xlsx', 'csv', 'md', 'docx', 'pdf', 'pptx', 'zip', 'tar', 'gzip', 'png', 'svg', 'mp3', 'webm', 'rtf', 'epub', 'sqlite', 'tiff', 'psd', 'icns', 'font', 'drawio', 'parquet', 'arrow', 'avro']) {
            expect(window.UVRegistry.forKind(kind), kind).not.toBeNull();
        }
        expect(window.UVRegistry.forKind('binary')).toBeNull();
        expect(window.UVRegistry.forExtension('markdown').id).toBe('markdown');
    });

    it('lets a newly registered format open a file with no change to the shell', async () => {
        const rendered = [];
        const { window, init } = bootViewer({
            beforeViewer: (w) => w.UVRegistry.register({
                id: 'toy', extensions: ['toy'], kinds: ['toy'], paneId: 'doc-viewer',
                detect: async (ctx) => (ctx.fileData.name.endsWith('.toy') ? 'toy' : null),
                render: async (ctx) => { rendered.push(ctx.fileData.name); ctx.showDocumentPane('toy note'); },
            }),
        });
        init('a.toy', new Uint8Array([1, 2, 3]));
        await settle();
        expect(rendered).toEqual(['a.toy']);
        expect(window.document.getElementById('doc-note').textContent).toBe('toy note');
    });

    it('releases a viewer that fails to render, then shows the preview', async () => {
        let destroyed = 0;
        const { window, init, sent } = bootViewer({
            beforeViewer: (w) => w.UVRegistry.register({
                id: 'broken', extensions: ['brk'], kinds: ['brk'], paneId: 'doc-viewer',
                render: async () => { throw new Error('cannot draw'); },
                destroy: () => { destroyed += 1; },
            }),
        });
        window.UVFormats.sniff = async () => ({ kind: 'brk' });
        init('a.brk', new Uint8Array([1, 2, 3]));
        await settle();
        expect(destroyed).toBeGreaterThanOrEqual(1);
        expect(sent.some((m) => m.type === 'renderFailed' && /cannot draw/.test(m.message))).toBe(true);
        expect(window.document.getElementById('fallback-viewer').classList.contains('hidden')).toBe(false);
    });
});

describe('spreadsheet in the shell', () => {
    async function workbookBytes(sheets) {
        const wb = new ExcelJS.Workbook();
        sheets.forEach(([name, rows]) => wb.addWorksheet(name).addRows(rows));
        return new Uint8Array(await wb.xlsx.writeBuffer());
    }
    async function readSaved(sent) {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(savedBytes(sent).at(-1));
        return wb;
    }
    /** Waits until the sheet has drawn its cells; a slow runner can take far longer than a fixed pause. */
    const sheetReady = async (window, timeout = 10000) => {
        const end = Date.now() + timeout;
        while (!window.document.getElementById('cell-2-1')) {
            if (Date.now() > end) throw new Error('the sheet did not draw its cells within 10 s');
            await settle(25);
        }
    };
    /** Types into the formula bar and presses Enter. The viewer then opens the cell editor (as it always has), so Escape closes it. */
    const type = (window, row, col, text) => {
        const bar = window.document.getElementById('formula-input');
        window.document.getElementById(`cell-${row}-${col}`).dispatchEvent(new window.MouseEvent('mousedown', { button: 0, bubbles: true }));
        bar.focus();
        bar.value = text;
        bar.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    };

    it('edits a cell, undoes and redoes it with deltas, and saves the right bytes', async () => {
        const { window, init, post, sent } = bootViewer({ libs: SHEET_LIBS });
        init('book.xlsx', await workbookBytes([['One', [['a', 'b'], [1, 2]]]]));
        await sheetReady(window);
        type(window, 2, 1, '42');
        await settle();
        expect(window.document.getElementById('cell-2-1').textContent).toBe('42');
        expect(sent.filter((m) => m.type === 'contentChanged')).toHaveLength(1);

        post({ type: 'requestSave' });
        await settle(300);
        expect((await readSaved(sent)).worksheets[0].getCell(2, 1).value).toBe(42);

        post({ type: 'undo' });
        await settle(100);
        expect(window.document.getElementById('cell-2-1').textContent).toBe('1');
        post({ type: 'redo' });
        await settle(100);
        expect(window.document.getElementById('cell-2-1').textContent).toBe('42');
    });

    it('reuses the saved bytes until the next edit', async () => {
        const { window, init, post, sent } = bootViewer({ libs: SHEET_LIBS });
        init('book.xlsx', await workbookBytes([['One', [['a'], [1]]]]));
        await sheetReady(window);
        type(window, 2, 1, '5');
        post({ type: 'requestSave' });
        await settle(300);
        post({ type: 'requestSave' });
        await settle(100);
        const [first, second] = savedBytes(sent);
        expect(second.equals(first)).toBe(true);
        type(window, 2, 1, '6');
        post({ type: 'requestSave' });
        await settle(300);
        expect(savedBytes(sent).at(-1).equals(first)).toBe(false);
    });

    it('undoes two edits made at once in the order they were made', async () => {
        const { window, init, post } = bootViewer({ libs: SHEET_LIBS });
        init('book.xlsx', await workbookBytes([['One', [['a'], [1]]]]));
        await sheetReady(window);
        type(window, 2, 1, '2');
        type(window, 2, 1, '3');
        await settle(20);
        expect(window.document.getElementById('cell-2-1').textContent).toBe('3');
        post({ type: 'undo' });
        await settle(50);
        expect(window.document.getElementById('cell-2-1').textContent).toBe('2');
        post({ type: 'undo' });
        await settle(50);
        expect(window.document.getElementById('cell-2-1').textContent).toBe('1');
    });

    it('saves a .csv-named spreadsheet as CSV text, not as spreadsheet bytes under a csv name', async () => {
        const { window, init, post, sent } = bootViewer({ libs: SHEET_LIBS });
        init('data.csv', await workbookBytes([['Only', [['a', 'b'], [1, 2]]]]));
        await settle(300);
        type(window, 2, 1, '9');
        post({ type: 'requestSave' });
        await settle(300);
        expect(savedBytes(sent).at(-1).toString()).toBe('a,b\n9,2');
        expect(sent.some((m) => m.type === 'log' && /named \.csv/.test(m.message))).toBe(true);
    });

    it('refuses to save a multi-sheet spreadsheet named .csv, and says why', async () => {
        const { init, post, sent } = bootViewer({ libs: SHEET_LIBS });
        init('data.csv', await workbookBytes([['A', [[1]]], ['B', [[2]]]]));
        await settle(300);
        post({ type: 'requestSave' });
        await settle(200);
        expect(savedBytes(sent)).toHaveLength(0);
        expect(sent.some((m) => m.type === 'error' && /2 sheets/.test(m.message))).toBe(true);
    });

    it('still saves a real CSV as CSV with its BOM and line endings', async () => {
        const { window, init, post, sent } = bootViewer({ libs: SHEET_LIBS });
        init('plain.csv', new TextEncoder().encode('﻿a,b\r\n1,2\r\n'));
        await settle(300);
        type(window, 2, 2, '7');
        post({ type: 'requestSave' });
        await settle(300);
        expect(savedBytes(sent).at(-1).toString()).toBe('\ufeffa,b\r\n1,7');
    });
});
