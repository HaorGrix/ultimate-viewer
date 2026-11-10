import { describe, it, expect } from 'vitest';
import { COPY_EDIT_EXTENSIONS, canEditAsCopy, isEditable } from '../src/formats';
import { isSafeExportName, parseWebviewMessage } from '../src/messages';

const MAX = 1024;

describe('canEditAsCopy', () => {
    it('is off unless allowEditing is on, and covers zip-family archives and common images only', () => {
        for (const ext of ['zip', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aiff', 'opus']) {
            expect(canEditAsCopy(ext, { allowEditing: true })).toBe(true);
            expect(canEditAsCopy(ext, { allowEditing: false })).toBe(false);
        }
        for (const ext of ['epub', 'docx', 'xlsx', 'pptx', 'odt', 'tar', '7z', 'tiff']) expect(COPY_EDIT_EXTENSIONS.has(ext)).toBe(false);
    });
    it('does not make the original file writable in place', () => {
        for (const ext of ['zip', 'png', 'jpg']) expect(isEditable(ext, { allowEditing: true, editWordDocuments: true })).toBe(false);
    });
});

describe('webview messages for the editors', () => {
    it('accepts the file picker request and nothing extra', () => {
        expect(parseWebviewMessage({ type: 'pickFileToAdd', path: '/etc/passwd' }, MAX)).toEqual({ type: 'pickFileToAdd' });
    });
    it('accepts a zip export with a .zip name only', () => {
        const data = new Uint8Array([1, 2, 3]);
        expect(parseWebviewMessage({ type: 'exportFile', name: 'a-edited.zip', format: 'zip', data }, MAX)?.type).toBe('exportFile');
        expect(parseWebviewMessage({ type: 'exportFile', name: 'a-edited.png', format: 'zip', data }, MAX)).toBeNull();
        expect(parseWebviewMessage({ type: 'exportFile', name: '../a.zip', format: 'zip', data }, MAX)).toBeNull();
        expect(parseWebviewMessage({ type: 'exportFile', name: 'a.zip', format: 'zip', data: new Uint8Array(MAX + 1) }, MAX)).toBeNull();
        expect(isSafeExportName('x.zip', 'zip')).toBe(true);
    });
});
