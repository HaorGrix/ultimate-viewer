import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const Z = require('../src/webview/cryptoZip.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'edge', name)));
const NOTES = 'Secret notes inside the encrypted archive. Purple giraffes.\n'.repeat(3);

async function list(plain) {
    const zip = await JSZip.loadAsync(plain, { checkCRC32: false });
    const out = {};
    for (const name of Object.keys(zip.files)) if (!zip.files[name].dir) out[name] = await zip.file(name).async('string');
    return out;
}

describe('WinZip AES', () => {
    for (const name of ['aes128.zip', 'aes192.zip', 'aes256.zip', 'aes256-stored.zip', 'aes256-ae1.zip']) {
        it(`opens ${name} (made by pyzipper) and returns a plain zip with every file`, async () => {
            const plain = await Z.open(fixture(name)).unlock('secret');
            const files = await list(plain);
            expect(files['notes.txt']).toBe(NOTES);
            expect(files['data/numbers.csv']).toBe('a,b\n1,2\n3,4\n');
            expect(Z.parseDirectory(plain).every((e) => (e.flags & 1) === 0)).toBe(true);
        });
    }

    it('keeps the real CRC-32 for AE-1 and writes zero for AE-2, as the format says', async () => {
        const ae1 = Z.parseDirectory(await Z.open(fixture('aes256-ae1.zip')).unlock('secret'));
        const ae2 = Z.parseDirectory(await Z.open(fixture('aes256.zip')).unlock('secret'));
        expect(ae1.every((e) => e.crc === Z.crc32(new TextEncoder().encode(e.name.length === 9 ? NOTES : 'a,b\n1,2\n3,4\n')))).toBe(true);
        expect(ae2.every((e) => e.crc === 0)).toBe(true);
    });

    it('says the password is wrong', async () => {
        await expect(Z.open(fixture('aes256.zip')).unlock('Secret')).rejects.toMatchObject({ code: 'wrong-password' });
        await expect(Z.open(fixture('aes128.zip')).unlock('')).rejects.toMatchObject({ code: 'wrong-password' });
    });

    it('refuses an entry whose data was changed, even with the right password', async () => {
        const bytes = fixture('aes256.zip').slice();
        const smallest = Z.parseDirectory(bytes).sort((a, b) => a.csize - b.csize)[0];
        bytes[smallest.data.byteOffset + 20] ^= 0xff;
        await expect(Z.open(bytes).unlock('secret')).rejects.toMatchObject({ code: 'damaged' });
    });
});

describe('ZipCrypto', () => {
    it('opens the archive made by zip -P, with deflated and stored entries', async () => {
        const files = await list(await Z.open(fixture('zipcrypto-deflate.zip')).unlock('secret'));
        expect(files['notes.txt']).toBe(NOTES);
        expect(files['data/numbers.csv']).toBe('a,b\n1,2\n3,4\n');
        const single = await list(await Z.open(fixture('password-protected.zip')).unlock('secret'));
        expect(Object.keys(single)).toEqual(['secret.txt']);
    });

    it('says the password is wrong, even when the check byte matches by chance', async () => {
        const opened = Z.open(fixture('zipcrypto-deflate.zip'));
        const wrong = [];
        for (let i = 0; i < 600; i++) {
            try { await opened.unlock('guess-' + i); wrong.push('accepted'); } catch (e) { wrong.push(e.code); }
        }
        expect(new Set(wrong)).toEqual(new Set(['wrong-password']));
    });
});

describe('hostile archives', () => {
    it('refuses zip64 and strong encryption with a plain message', () => {
        const strong = fixture('zipcrypto-deflate.zip').slice();
        const view = new DataView(strong.buffer);
        for (let i = 0; i < strong.length - 4; i++) if (view.getUint32(i, true) === 0x02014b50) { view.setUint16(i + 8, view.getUint16(i + 8, true) | 0x40, true); break; }
        expect(() => Z.open(strong)).toThrowError(/strong-encryption/);
        const big = fixture('zipcrypto-deflate.zip').slice();
        const bv = new DataView(big.buffer);
        for (let i = 0; i < big.length - 4; i++) if (bv.getUint32(i, true) === 0x02014b50) { bv.setUint32(i + 20, 0xffffffff, true); break; }
        expect(() => Z.open(big)).toThrowError(/zip64/);
    });

    it('ends in a CryptoError for truncation and random damage, never anything else', async () => {
        const good = fixture('aes256.zip');
        let seed = 11;
        const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        for (let n = 0; n < 300; n++) {
            const bytes = n % 2 ? good.slice(0, Math.floor(rand() * good.length)) : good.slice();
            if (n % 2 === 0) for (let k = 0; k < 4; k++) bytes[Math.floor(rand() * bytes.length)] = Math.floor(rand() * 256);
            try { await Z.open(bytes).unlock('secret'); } catch (error) { expect(error.name).toBe('CryptoError'); }
        }
    });

    it('refuses a zip with no encrypted entry or no directory', () => {
        expect(() => Z.open(new Uint8Array(30))).toThrowError(/damaged/);
    });
});
