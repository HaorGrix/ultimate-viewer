import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const P = require('../src/webview/protection.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'edge', name)));
const enc = (s) => new TextEncoder().encode(s);

describe('encrypted Office files', () => {
    it('recognises a password-protected Word document and names the app', async () => {
        const lock = await P.detect(JSZip, fixture('password-protected.docx'), 'report.docx');
        expect(lock).toMatchObject({ family: 'office', app: 'Word document' });
        expect(lock.message).toContain('{app}');
        expect(lock.message).toContain('password-protected');
    });

    it('recognises a password-protected Excel workbook', async () => {
        expect(await P.detect(JSZip, fixture('password-protected.xlsx'), 'sales.xlsx')).toMatchObject({ family: 'office', app: 'Excel workbook' });
    });

    it('falls back to a generic name for an unknown extension', async () => {
        expect(await P.detect(JSZip, fixture('password-protected.docx'), 'renamed.dat')).toMatchObject({ app: 'Office file' });
    });

    it('does not claim an old Office file that is not encrypted', async () => {
        const ole = new Uint8Array(1024);
        ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
        expect(await P.detect(JSZip, ole, 'legacy.doc')).toBeNull();
    });
});

describe('encrypted OpenDocument files', () => {
    it('recognises encryption declared in the manifest', async () => {
        expect(await P.detect(JSZip, fixture('password-protected.odt'), 'letter.odt')).toMatchObject({ family: 'opendocument' });
    });

    it('opens a normal OpenDocument file', async () => {
        const zip = new JSZip();
        zip.file('mimetype', 'application/vnd.oasis.opendocument.text');
        zip.file('META-INF/manifest.xml', '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="content.xml"/></manifest:manifest>');
        zip.file('content.xml', '<office:document-content/>');
        const bytes = await zip.generateAsync({ type: 'uint8array' });
        expect(await P.detect(JSZip, bytes, 'letter.odt')).toBeNull();
    });
});

describe('encrypted zip archives', () => {
    it('reads only the directory and finds an encrypted entry', async () => {
        expect(P.zipHasEncryptedEntries(fixture('password-protected.zip'))).toBe(true);
        expect(await P.detect(JSZip, fixture('password-protected.zip'), 'a.zip')).toMatchObject({ family: 'zip' });
    });

    it('leaves a normal zip alone', async () => {
        const zip = new JSZip();
        zip.file('a.txt', 'hello');
        const bytes = await zip.generateAsync({ type: 'uint8array' });
        expect(P.zipHasEncryptedEntries(bytes)).toBe(false);
        expect(await P.detect(JSZip, bytes, 'a.zip')).toBeNull();
    });

    it('survives a damaged directory without throwing', async () => {
        const bytes = fixture('password-protected.zip');
        for (const cut of [10, 22, 60, bytes.length - 5, bytes.length - 30]) {
            expect(() => P.zipHasEncryptedEntries(bytes.subarray(0, cut))).not.toThrow();
        }
    });
});

describe('files with a database extension', () => {
    it('accepts a real SQLite header', async () => {
        expect(await P.detect(JSZip, enc('SQLite format 3\u0000' + 'x'.repeat(100)), 'shop.sqlite')).toBeNull();
    });

    it('says an encrypted-looking file is not an SQLite database', async () => {
        const noise = Uint8Array.from({ length: 4096 }, (_, i) => (i * 131 + 7) % 256);
        const lock = await P.detect(JSZip, noise, 'secret.db');
        expect(lock).toMatchObject({ family: 'database' });
        expect(lock.message).toContain('SQLCipher');
    });

    it('only judges database extensions', async () => {
        expect(await P.detect(JSZip, enc('plain text'), 'notes.txt')).toBeNull();
    });
});

describe('nothing to say', () => {
    it('returns null for empty and missing input', async () => {
        expect(await P.detect(JSZip, new Uint8Array(0), 'a.docx')).toBeNull();
        expect(await P.detect(JSZip, null, 'a.docx')).toBeNull();
    });
});
