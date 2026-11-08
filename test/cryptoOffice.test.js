import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const Office = require('../src/webview/cryptoOffice.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'edge', name)));
const asText = async (bytes, part) => (await JSZip.loadAsync(bytes)).file(part).async('string');

describe('Agile encryption (Office 2010 and later)', () => {
    it('opens a Word document with the right password and gives back the plain package', async () => {
        const opened = Office.open(fixture('password-protected.docx'));
        expect(opened.scheme).toBe('agile');
        const progress = [];
        const plain = await opened.unlock('secret', { onProgress: (f) => progress.push(f) });
        expect(plain[0]).toBe(0x50);
        expect(await asText(plain, 'word/document.xml')).toContain('<w:document');
        expect(progress.length).toBeGreaterThan(5);
        expect(progress.every((f) => f >= 0 && f <= 1)).toBe(true);
    }, 60000);

    it('opens an Excel workbook', async () => {
        const plain = await Office.open(fixture('password-protected.xlsx')).unlock('secret');
        expect(await asText(plain, 'xl/workbook.xml')).toContain('<workbook');
    }, 60000);

    it('says the password is wrong, then still accepts the right one on the same file', async () => {
        const opened = Office.open(fixture('password-protected.docx'));
        await expect(opened.unlock('not-the-password')).rejects.toMatchObject({ code: 'wrong-password' });
        await expect(opened.unlock('')).rejects.toMatchObject({ code: 'wrong-password' });
        expect((await opened.unlock('secret')).length).toBeGreaterThan(1000);
    }, 120000);

    it('refuses a file whose package was changed, even with the right password', async () => {
        const bytes = fixture('password-protected.docx').slice();
        // Flip a byte inside the EncryptedPackage stream (the largest stream, near the end of the file).
        bytes[bytes.length - 2000] ^= 0xff;
        await expect(Office.open(bytes).unlock('secret')).rejects.toMatchObject({ code: 'damaged' });
    }, 60000);

    it('refuses an absurd spin count before doing any work', () => {
        const bytes = fixture('password-protected.docx').slice();
        const text = Buffer.from(bytes).toString('latin1');
        const at = text.indexOf('spinCount="100000"');
        expect(at).toBeGreaterThan(0);
        Buffer.from(bytes.buffer).write('spinCount="9999999" '.slice(0, 19), at, 'latin1');
        expect(() => Office.open(bytes)).toThrowError(/more password work/);
    });
});

describe('Standard encryption (Office 2007)', () => {
    it('opens a document made by LibreOffice, which msoffcrypto-tool also decrypts', async () => {
        const opened = Office.open(fixture('standard-encryption.docx'));
        expect(opened.scheme).toBe('standard');
        const plain = await opened.unlock('secret');
        const xml = await asText(plain, 'word/document.xml');
        expect(xml).toContain('purple giraffes');
    }, 60000);

    it('says the password is wrong', async () => {
        await expect(Office.open(fixture('standard-encryption.docx')).unlock('Secret')).rejects.toMatchObject({ code: 'wrong-password' });
    }, 60000);
});

describe('hostile descriptors', () => {
    it('ends in a plain error for files that are not compound files or are cut short', () => {
        const good = fixture('password-protected.docx');
        expect(() => Office.open(new Uint8Array(100))).toThrowError(/damaged/);
        expect(() => Office.open(new Uint8Array(4096).fill(7))).toThrowError(/damaged/);
        for (const cut of [512, 1024, 2048, 4096, 5000, 6000, good.length - 1]) {
            try { Office.open(good.slice(0, cut)); } catch (error) { expect(error.name).toBe('CryptoError'); }
        }
        expect(() => Office.open(good.slice(0, 2048))).toThrowError(/damaged/);
    });

    it('never throws anything but a CryptoError for random damage', () => {
        const good = fixture('password-protected.docx');
        let seed = 7;
        const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        for (let n = 0; n < 300; n++) {
            const bytes = good.slice();
            for (let k = 0; k < 6; k++) bytes[Math.floor(rand() * 1536)] = Math.floor(rand() * 256);
            try { Office.open(bytes); } catch (error) { expect(error.name).toBe('CryptoError'); }
        }
    });

    it('rejects an unsupported scheme with a clear message', () => {
        expect(() => Office.parseEncryptionInfo(new Uint8Array([1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toThrowError(/cannot open/);
    });
});
