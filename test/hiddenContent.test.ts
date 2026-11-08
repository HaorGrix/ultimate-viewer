import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { parseHiddenAutoScan } from '../src/hiddenContent';
import { parseWebviewMessage } from '../src/messages';

describe('parseHiddenAutoScan', () => {
    it('accepts the three modes and falls back to badge for anything else', () => {
        expect(parseHiddenAutoScan('off')).toBe('off');
        expect(parseHiddenAutoScan('banner')).toBe('banner');
        expect(parseHiddenAutoScan('badge')).toBe('badge');
        for (const value of [undefined, null, '', 'ON', 'always', 7, {}]) expect(parseHiddenAutoScan(value)).toBe('badge');
    });
});

describe('the hidden-content report goes through the existing export channel', () => {
    const require = createRequire(__filename);
    const model = require('../src/webview/hidden/model.js') as { reportFileName(name: string): string };
    const data = new Uint8Array([35, 32, 82]);
    it('accepts the file name the page builds, whatever the document is called', () => {
        for (const name of ['report.docx', '../../etc/passwd', 'a\u202Eb:c*?.pdf', '.hidden', '', 'x'.repeat(400), '\u09AC\u09BE\u0982\u09B2\u09BE.docx']) {
            const file = model.reportFileName(name);
            expect(parseWebviewMessage({ type: 'exportFile', name: file, format: 'md', data }, 10), name).toEqual({ type: 'exportFile', name: file, format: 'md', data });
        }
    });
    it('refuses the md format with another extension', () => {
        expect(parseWebviewMessage({ type: 'exportFile', name: 'x.txt', format: 'md', data }, 10)).toBeNull();
    });
});
