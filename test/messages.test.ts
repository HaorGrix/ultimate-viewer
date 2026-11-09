import { describe, it, expect } from 'vitest';
import { MAX_STATE_BYTES, hasPdfHeader, parseViewState, parseWebviewMessage } from '../src/messages';

describe('links and file actions', () => {
    it('lets web and mail links out and refuses everything else', () => {
        for (const url of ['https://haorgrix.com/', 'http://example.com', 'mailto:a@b.co']) {
            expect(parseWebviewMessage({ type: 'openLink', url }, 10)).toEqual({ type: 'openLink', url });
        }
        for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'command:workbench.action.reloadWindow', 'vscode://x', 'not a url', 7, 'https://' + 'a'.repeat(3000)]) {
            expect(parseWebviewMessage({ type: 'openLink', url }, 10)).toBeNull();
        }
    });
    it('accepts the three file actions', () => {
        for (const type of ['openAsText', 'openExternal', 'reveal', 'reloadWindow']) expect(parseWebviewMessage({ type }, 10)).toEqual({ type });
    });
});

describe('view mode', () => {
    it('accepts the hex view and the automatic view and nothing else', () => {
        expect(parseWebviewMessage({ type: 'viewMode', mode: 'hex' }, 10)).toEqual({ type: 'viewMode', mode: 'hex' });
        expect(parseWebviewMessage({ type: 'viewMode', mode: 'auto' }, 10)).toEqual({ type: 'viewMode', mode: 'auto' });
        for (const mode of ['text', '', 7, null, undefined, { mode: 'hex' }]) expect(parseWebviewMessage({ type: 'viewMode', mode }, 10)).toBeNull();
    });
});

describe('parseWebviewMessage', () => {
    it('accepts simple messages', () => {
        expect(parseWebviewMessage({ type: 'ready' }, 10)).toEqual({ type: 'ready' });
        expect(parseWebviewMessage({ type: 'saveRequested' }, 10)).toEqual({ type: 'saveRequested' });
    });
    it('accepts render reports', () => {
        expect(parseWebviewMessage({ type: 'rendered' }, 10)).toEqual({ type: 'rendered' });
        expect(parseWebviewMessage({ type: 'renderFailed', message: 'boom' }, 10)).toEqual({ type: 'renderFailed', message: 'boom' });
        expect(parseWebviewMessage({ type: 'renderFailed' }, 10)).toBeNull();
    });
    it('rejects junk', () => {
        for (const bad of [null, 'x', 5, {}, { type: 'nope' }, { type: 7 }]) {
            expect(parseWebviewMessage(bad, 10)).toBeNull();
        }
    });
    it('accepts ArrayBuffer and typed-array save payloads', () => {
        const fromBuffer = parseWebviewMessage({ type: 'save', data: new Uint8Array([1, 2, 3]).buffer }, 10);
        expect(fromBuffer?.type === 'save' && Array.from(fromBuffer.data)).toEqual([1, 2, 3]);
        const fromView = parseWebviewMessage({ type: 'save', data: new Uint8Array([4]) }, 10);
        expect(fromView?.type === 'save' && Array.from(fromView.data)).toEqual([4]);
    });
    it('rejects plain arrays, strings and oversize payloads', () => {
        expect(parseWebviewMessage({ type: 'save', data: [1, 2] }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'save', data: 'abc' }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'save', data: new Uint8Array(11) }, 10)).toBeNull();
    });
    it('truncates long error text and requires a string', () => {
        const long = parseWebviewMessage({ type: 'error', message: 'x'.repeat(2000) }, 10);
        expect(long?.type === 'error' && long.message.length).toBe(500);
        expect(parseWebviewMessage({ type: 'error', message: 5 }, 10)).toBeNull();
    });
});

describe('view state message', () => {
    it('accepts a plain object and returns a clean copy', () => {
        const state = { scrollTop: 120, zoom: 1.5, page: 3, nested: { a: [1, 2] } };
        const parsed = parseWebviewMessage({ type: 'state', state }, 10);
        expect(parsed).toEqual({ type: 'state', state });
        expect(parsed?.type === 'state' && parsed.state).not.toBe(state);
    });
    it('drops functions and undefined through the JSON copy', () => {
        const parsed = parseWebviewMessage({ type: 'state', state: { a: 1, b: undefined, c: () => 1 } }, 10);
        expect(parsed).toEqual({ type: 'state', state: { a: 1 } });
    });
    it('rejects non-objects, arrays and null', () => {
        for (const state of [null, undefined, 'x', 5, [1], true]) {
            expect(parseWebviewMessage({ type: 'state', state }, 10)).toBeNull();
        }
    });
    it('rejects circular state', () => {
        const state: Record<string, unknown> = {};
        state.self = state;
        expect(parseViewState(state)).toBeNull();
    });
    it('caps the size at 64 KB', () => {
        expect(MAX_STATE_BYTES).toBe(65536);
        const fits = { s: 'x'.repeat(MAX_STATE_BYTES - 8) };
        expect(JSON.stringify(fits).length).toBe(MAX_STATE_BYTES);
        expect(parseViewState(fits)).not.toBeNull();
        expect(parseViewState({ s: 'x'.repeat(MAX_STATE_BYTES) })).toBeNull();
    });
});

describe('exportFile', () => {
    const data = new Uint8Array([1, 2, 3]);
    it('accepts a bare file name with the right extension for each format', () => {
        for (const format of ['html', 'pdf', 'docx', 'csv', 'tsv', 'xlsx', 'json', 'md']) {
            expect(parseWebviewMessage({ type: 'exportFile', name: `notes.${format}`, format, data }, 10)).toEqual({ type: 'exportFile', name: `notes.${format}`, format, data });
        }
        expect(parseWebviewMessage({ type: 'exportFile', name: 'বাংলা নোট.docx', format: 'docx', data }, 10)).not.toBeNull();
    });
    it('refuses folders, hidden names, wrong extensions and unknown formats', () => {
        for (const name of ['../x.pdf', 'a/b.pdf', 'a\\b.pdf', '.pdf', '.hidden.pdf', 'x.html', 'x', '', 'a\u0000b.pdf', 'x'.repeat(300) + '.pdf', 'a:b.pdf', 7]) {
            expect(parseWebviewMessage({ type: 'exportFile', name, format: 'pdf', data }, 10)).toBeNull();
        }
        expect(parseWebviewMessage({ type: 'exportFile', name: 'x.exe', format: 'exe', data }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'exportFile', name: 'x.pdf', format: 7, data }, 10)).toBeNull();
    });
    it('refuses empty, oversized and non-binary payloads', () => {
        expect(parseWebviewMessage({ type: 'exportFile', name: 'x.pdf', format: 'pdf', data: new Uint8Array(0) }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'exportFile', name: 'x.pdf', format: 'pdf', data: new Uint8Array(11) }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'exportFile', name: 'x.pdf', format: 'pdf', data: 'abc' }, 10)).toBeNull();
        expect(parseWebviewMessage({ type: 'exportFile', name: 'x.pdf', format: 'pdf' }, 10)).toBeNull();
    });
});

describe('printFile', () => {
    const pdf = new Uint8Array(Buffer.from('%PDF-1.4\n1 0 obj\n'));
    it('accepts a PDF with a safe name', () => {
        expect(parseWebviewMessage({ type: 'printFile', name: 'report.pdf', data: pdf }, 1000)).toEqual({ type: 'printFile', name: 'report.pdf', data: pdf });
        expect(parseWebviewMessage({ type: 'printFile', name: 'বাংলা.pdf', data: new Uint8Array(Buffer.from('junk%PDF-1.7 x')) }, 1000)).not.toBeNull();
    });
    it('refuses unsafe names and the wrong extension', () => {
        for (const name of ['../x.pdf', 'a/b.pdf', '.pdf', '.h.pdf', 'x.html', 'x', '', 'a\u0000b.pdf', 7]) {
            expect(parseWebviewMessage({ type: 'printFile', name, data: pdf }, 1000)).toBeNull();
        }
    });
    it('refuses data that is not a PDF, empty, oversized or not binary', () => {
        expect(parseWebviewMessage({ type: 'printFile', name: 'x.pdf', data: new Uint8Array(Buffer.from('<html>hello</html>')) }, 1000)).toBeNull();
        expect(parseWebviewMessage({ type: 'printFile', name: 'x.pdf', data: new Uint8Array(0) }, 1000)).toBeNull();
        expect(parseWebviewMessage({ type: 'printFile', name: 'x.pdf', data: pdf }, 5)).toBeNull();
        expect(parseWebviewMessage({ type: 'printFile', name: 'x.pdf', data: 'abc' }, 1000)).toBeNull();
        expect(parseWebviewMessage({ type: 'printFile', name: 'x.pdf' }, 1000)).toBeNull();
    });
    it('only finds the header in the first 1024 bytes', () => {
        const late = new Uint8Array(2000);
        late.set(Buffer.from('%PDF-1.4'), 1500);
        expect(hasPdfHeader(late)).toBe(false);
    });
});

describe('refresh request', () => {
    it('is accepted and only an explicit true means discard', () => {
        expect(parseWebviewMessage({ type: 'refresh' }, 10)).toEqual({ type: 'refresh', discard: false });
        expect(parseWebviewMessage({ type: 'refresh', discard: true }, 10)).toEqual({ type: 'refresh', discard: true });
        for (const discard of [false, 'true', 1, null, {}]) {
            expect(parseWebviewMessage({ type: 'refresh', discard }, 10)).toEqual({ type: 'refresh', discard: false });
        }
    });
    it('drops extra fields', () => {
        expect(parseWebviewMessage({ type: 'refresh', discard: true, path: '/etc/passwd' }, 10)).toEqual({ type: 'refresh', discard: true });
    });
});

describe('place messages', () => {
    it('accepts a valid place to copy and returns the clean location', () => {
        expect(parseWebviewMessage({ type: 'copyLink', location: { page: 3 } }, 10)).toEqual({ type: 'copyLink', location: { page: 3 } });
        expect(parseWebviewMessage({ type: 'copyLink', location: { sheet: 'Sales', cell: 'b7' } }, 10)).toEqual({ type: 'copyLink', location: { sheet: 'Sales', cell: 'B7' } });
    });
    it('refuses a place that is not valid, has extra keys or is not an object', () => {
        for (const location of [{ page: 0 }, { page: 1, zoom: 2 }, { entry: '../x' }, { line: 'x' }, {}, [], null, 'page=1', 7, { heading: 'x'.repeat(300) }]) {
            expect(parseWebviewMessage({ type: 'copyLink', location }, 10), JSON.stringify(location)).toBeNull();
        }
        expect(parseWebviewMessage({ type: 'copyLink' }, 10)).toBeNull();
    });
    it('accepts the answer to a navigation request and checks its id', () => {
        expect(parseWebviewMessage({ type: 'navigated', ok: true, id: 4 }, 10)).toEqual({ type: 'navigated', ok: true, id: 4 });
        expect(parseWebviewMessage({ type: 'navigated', ok: false }, 10)).toEqual({ type: 'navigated', ok: false });
        for (const bad of [{ ok: 'yes' }, { ok: true, id: -1 }, { ok: true, id: 1.5 }, { ok: true, id: '4' }, {}]) {
            expect(parseWebviewMessage({ type: 'navigated', ...bad }, 10), JSON.stringify(bad)).toBeNull();
        }
    });
});

describe('review messages', () => {
    it('accepts the five review messages with a known baseline', () => {
        for (const type of ['reviewCompare', 'reviewRevert', 'reviewImage']) {
            for (const baseline of ['previous', 'git', 'saved']) expect(parseWebviewMessage({ type, baseline }, 10)).toEqual({ type, baseline });
        }
        expect(parseWebviewMessage({ type: 'reviewAccept', extra: 1 }, 10)).toEqual({ type: 'reviewAccept' });
        expect(parseWebviewMessage({ type: 'reviewUndoRevert' }, 10)).toEqual({ type: 'reviewUndoRevert' });
    });

    it('refuses an unknown, missing or non-string baseline', () => {
        for (const baseline of ['head', '', 'PREVIOUS', 3, null, undefined, { kind: 'git' }, ['git']]) {
            for (const type of ['reviewCompare', 'reviewRevert', 'reviewImage']) expect(parseWebviewMessage({ type, baseline }, 10)).toBeNull();
        }
        expect(parseWebviewMessage({ type: 'reviewRevert' }, 10)).toBeNull();
    });
});
