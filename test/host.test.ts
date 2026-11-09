import { describe, it, expect } from 'vitest';

import { LOSSY_EXTENSIONS, MAX_PDF_EDIT_BYTES, STREAM_THRESHOLD_BYTES, canStream, isEditable } from '../src/formats';
import { toBase64 } from '../src/encoding';
import { hasPdfHeader, isSafeExportName, parseWebviewMessage } from '../src/messages';
import { sanitizeTempBase } from '../src/printTemp';

const core = require('../src/webview/printCore.js') as {
    printFileName(name: string): string;
    buildPdf(pages: Array<{ jpeg: Uint8Array; width: number; height: number }>): Uint8Array;
};

describe('canStream', () => {
    const MIB = 1024 * 1024;
    it('always streams media from local and remote files', () => {
        for (const ext of ['mp3', 'wav', 'mp4', 'mov', 'webm', 'ogg', 'flac', 'm4a', 'aac', 'aiff', 'amr']) {
            expect(canStream(ext, 'file', 0)).toBe(true);
            expect(canStream(ext, 'vscode-remote', 1)).toBe(true);
            expect(canStream(ext, 'vscode-vfs', 100 * MIB)).toBe(false);
        }
    });
    it('sends PDFs and images as bytes up to the threshold and streams above it', () => {
        expect(STREAM_THRESHOLD_BYTES).toBe(32 * MIB);
        for (const ext of ['pdf', 'png', 'jpg', 'svg']) {
            expect(canStream(ext, 'file', 0)).toBe(false);
            expect(canStream(ext, 'file', STREAM_THRESHOLD_BYTES)).toBe(false);
            expect(canStream(ext, 'file', STREAM_THRESHOLD_BYTES + 1)).toBe(true);
            expect(canStream(ext, 'vscode-vfs', STREAM_THRESHOLD_BYTES + 1)).toBe(false);
        }
    });
    it('never streams formats outside the streamed set', () => {
        expect(canStream('xlsx', 'file', 500 * MIB)).toBe(false);
    });
});

describe('isEditable', () => {
    const on = { allowEditing: true, editWordDocuments: false };
    it('keeps Word read-only unless opted in and honours the master switch', () => {
        expect(isEditable('docx', on)).toBe(false);
        expect(isEditable('docx', { ...on, editWordDocuments: true })).toBe(true);
        expect(isEditable('xlsx', on)).toBe(true);
        expect(isEditable('xlsx', { ...on, allowEditing: false })).toBe(false);
        expect(isEditable('xls', on)).toBe(false);
        expect(isEditable('pdf', on)).toBe(true);
        expect(isEditable('pdf', { ...on, allowEditing: false })).toBe(false);
    });
});

describe('PDF saving', () => {
    it('is not lossy: an incremental update keeps the original bytes, so no confirmation is asked', () => {
        expect(LOSSY_EXTENSIONS.has('pdf')).toBe(false);
    });
    it('caps editing at 100 MB', () => {
        expect(MAX_PDF_EDIT_BYTES).toBe(100 * 1024 * 1024);
    });
});

describe('toBase64', () => {
    it('matches Buffer for small and large inputs', () => {
        for (const size of [0, 1, 2, 3, 100, 0x8000, 0x8000 + 7, 200_000]) {
            const bytes = new Uint8Array(size).map((_, i) => (i * 31) % 256);
            expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
        }
    });
});

describe('print hand-off between the page and the host', () => {
    const hostile = ['report.docx', '../../etc/passwd', 'a;rm -rf ~.md', '.hidden', '', 'x'.repeat(500), 'a\u0000b.md', 'CON.txt', 'বাংলা নোট.md', 'a:b*c?.md', '\\server\\share.md'];
    it('the host accepts every name the page produces', () => {
        for (const name of hostile) {
            const printed = core.printFileName(name);
            expect(isSafeExportName(printed, 'pdf'), printed).toBe(true);
        }
    });
    it('the host builds a path-safe temporary name from any name', () => {
        for (const name of hostile) expect(sanitizeTempBase(name)).toMatch(/^[\p{L}\p{M}\p{N}._ -]+$/u);
    });
    it('a PDF the page writes passes the host check end to end', () => {
        const pdf = core.buildPdf([{ jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), width: 1, height: 1 }]);
        expect(hasPdfHeader(pdf)).toBe(true);
        expect(parseWebviewMessage({ type: 'printFile', name: core.printFileName('notes.md'), data: pdf }, 1_000_000)).not.toBeNull();
    });
});
