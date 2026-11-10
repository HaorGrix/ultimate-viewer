import { describe, it, expect } from 'vitest';
import { COPY_EDIT_EXTENSIONS, canEditAsCopy, isEditable } from '../src/formats';
import { isSafeExportName, parseWebviewMessage } from '../src/messages';

const MAX = 1024;

describe('canEditAsCopy', () => {
    it('is off unless allowEditing is on, and covers zip-family archives, tarballs and common images only (7z, rar, cab, iso and img stay read-only)', () => {
        for (const ext of ['zip', 'jar', 'war', 'apk', 'vsix', 'whl', 'nupkg', 'xpi', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tar', 'tgz', 'gz', 'txz', 'xz', 'tbz2', 'zst', 'tzst']) {
            expect(canEditAsCopy(ext, { allowEditing: true })).toBe(true);
            expect(canEditAsCopy(ext, { allowEditing: false })).toBe(false);
        }
        for (const ext of ['docx', 'xlsx', '7z', 'svg', 'tiff']) expect(COPY_EDIT_EXTENSIONS.has(ext)).toBe(false);
    });
    it('covers the Office copy editors and still never writes the original', () => {
        for (const ext of ['xlsm', 'xltx', 'xltm', 'xls', 'xlsb', 'ods', 'dotx', 'dotm', 'docm', 'odt', 'rtf', 'doc', 'wps', 'epub', 'pptx', 'pptm', 'ppsx', 'potx']) {
            expect(canEditAsCopy(ext, { allowEditing: true }), ext).toBe(true);
            expect(canEditAsCopy(ext, { allowEditing: false }), ext).toBe(false);
            expect(isEditable(ext, { allowEditing: true, editWordDocuments: true }), ext).toBe(false);
        }
        for (const ext of ['docx', 'xlsx', '7z', 'rar', 'cab', 'iso', 'img', 'svg', 'tiff']) expect(COPY_EDIT_EXTENSIONS.has(ext)).toBe(false);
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
    it('accepts a pptx export with a .pptx name only', () => {
        const data = new Uint8Array([1, 2, 3]);
        expect(parseWebviewMessage({ type: 'exportFile', name: 'deck-edited.pptx', format: 'pptx', data }, MAX)?.type).toBe('exportFile');
        expect(parseWebviewMessage({ type: 'exportFile', name: 'deck-edited.docx', format: 'pptx', data }, MAX)).toBeNull();
    });
});

describe('raw binary copies from the hex editor', () => {
    const data = new Uint8Array([1, 2, 3]);
    it('keep any safe original extension, or none', () => {
        for (const name of ['dump-edited.bin', 'rom-edited.dat', 'firmware-edited', 'a.b-edited.EXE']) {
            expect(parseWebviewMessage({ type: 'exportFile', name, format: 'bin', data }, MAX)?.type, name).toBe('exportFile');
        }
    });
    it('still refuse folders, hidden names, control characters and trailing dots', () => {
        for (const name of ['../x.bin', 'a/b.bin', '.hidden', 'x.', 'a\u0000.bin', 'a:b.bin', '']) {
            expect(parseWebviewMessage({ type: 'exportFile', name, format: 'bin', data }, MAX), name).toBeNull();
        }
    });
    it('do not loosen other formats', () => {
        expect(isSafeExportName('x.dat', 'zip')).toBe(false);
        expect(isSafeExportName('x-edited.tgz', 'tgz')).toBe(true);
    });
});
