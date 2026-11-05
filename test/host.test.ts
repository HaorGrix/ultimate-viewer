import { describe, it, expect } from 'vitest';
import { canStream, isEditable } from '../src/formats';
import { toBase64 } from '../src/encoding';

describe('canStream', () => {
    it('streams media and PDFs from local and remote files only', () => {
        expect(canStream('pdf', 'file')).toBe(true);
        expect(canStream('mp4', 'vscode-remote')).toBe(true);
        expect(canStream('pdf', 'vscode-vfs')).toBe(false);
        expect(canStream('xlsx', 'file')).toBe(false);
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
        expect(isEditable('pdf', on)).toBe(false);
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
