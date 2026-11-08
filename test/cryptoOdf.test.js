import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const Odf = require('../src/webview/cryptoOdf.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'edge', name)));
const read = async (bytes, part) => (await JSZip.loadAsync(bytes)).file(part).async('string');

describe('OpenDocument encryption (ODF 1.2, AES-256-CBC with PBKDF2)', () => {
    it('opens a text document written by LibreOffice and returns a plain package', async () => {
        const opened = await Odf.open(JSZip, fixture('password-protected.odt'));
        const progress = [];
        const plain = await opened.unlock('secret', { onProgress: (f) => progress.push(f) });
        const zip = await JSZip.loadAsync(plain);
        expect(await read(plain, 'content.xml')).toContain('purple giraffes');
        expect(await read(plain, 'mimetype')).toBe('application/vnd.oasis.opendocument.text');
        expect(Object.keys(zip.files)[0]).toBe('mimetype');
        expect(await read(plain, 'META-INF/manifest.xml')).not.toContain('encryption-data');
        expect(progress.at(-1)).toBe(1);
    }, 60000);

    it('opens a spreadsheet', async () => {
        const plain = await (await Odf.open(JSZip, fixture('password-protected.ods'))).unlock('secret');
        expect(await read(plain, 'content.xml')).toContain('alpha');
    }, 60000);

    it('says the password is wrong and then accepts the right one on the same file', async () => {
        const opened = await Odf.open(JSZip, fixture('password-protected.odt'));
        await expect(opened.unlock('Secret')).rejects.toMatchObject({ code: 'wrong-password' });
        await expect(opened.unlock('')).rejects.toMatchObject({ code: 'wrong-password' });
        expect((await opened.unlock('secret')).length).toBeGreaterThan(500);
    }, 120000);

    it('reports the two methods it cannot open with a message that names the way out', async () => {
        await expect(Odf.open(JSZip, fixture('odf14-argon2.odt'))).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('ODF 1.4') });
        await expect(Odf.open(JSZip, fixture('odf11-blowfish.odt'))).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('Blowfish') });
    });

    it('refuses an iteration count above the cap before deriving any key', async () => {
        const zip = await JSZip.loadAsync(fixture('password-protected.odt'));
        const manifest = await zip.file('META-INF/manifest.xml').async('string');
        zip.file('META-INF/manifest.xml', manifest.replace(/iteration-count="100000"/g, 'iteration-count="2000000000"'));
        const bytes = await zip.generateAsync({ type: 'uint8array' });
        await expect(Odf.open(JSZip, bytes)).rejects.toMatchObject({ code: 'too-heavy' });
    });

    it('refuses a part whose declared size is above the cap, and damaged details', async () => {
        const zip = await JSZip.loadAsync(fixture('password-protected.odt'));
        const manifest = await zip.file('META-INF/manifest.xml').async('string');
        const big = manifest.replace(/manifest:size="\d+"/, 'manifest:size="999999999999"');
        zip.file('META-INF/manifest.xml', big);
        await expect(Odf.open(JSZip, await zip.generateAsync({ type: 'uint8array' }))).rejects.toMatchObject({ code: 'damaged' });
        zip.file('META-INF/manifest.xml', manifest.replace(/manifest:salt="[^"]*"/, 'manifest:salt="!!!"'));
        await expect(Odf.open(JSZip, await zip.generateAsync({ type: 'uint8array' }))).rejects.toMatchObject({ code: 'damaged' });
        zip.file('META-INF/manifest.xml', manifest.replace(/manifest:initialisation-vector="[^"]*"/, 'manifest:initialisation-vector="AAAA"'));
        await expect(Odf.open(JSZip, await zip.generateAsync({ type: 'uint8array' }))).rejects.toMatchObject({ code: 'damaged' });
    });

    it('treats a file that is not a zip as damaged', async () => {
        await expect(Odf.open(JSZip, new Uint8Array(200).fill(1))).rejects.toMatchObject({ code: 'damaged' });
    });
});
