import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { createCipheriv, randomBytes } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const C = require('../src/webview/cryptoCore.js');
const hex = (s) => new Uint8Array(Buffer.from(s, 'hex'));

describe('AES without padding', () => {
    it('decrypts CBC data that has no padding, for all three key sizes', async () => {
        for (const size of [16, 24, 32]) {
            const key = randomBytes(size);
            const iv = randomBytes(16);
            const plain = randomBytes(16 * 7);
            const cipher = createCipheriv(`aes-${size * 8}-cbc`, key, iv).setAutoPadding(false);
            const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
            const out = await C.aesCbcDecryptNoPad(new Uint8Array(key), new Uint8Array(iv), new Uint8Array(encrypted));
            expect(Buffer.from(out).equals(plain)).toBe(true);
        }
    });

    it('round-trips through the no-padding encryptor', async () => {
        const key = new Uint8Array(randomBytes(32));
        const iv = new Uint8Array(randomBytes(16));
        const plain = new Uint8Array(randomBytes(64));
        const encrypted = await C.aesCbcEncryptNoPad(key, iv, plain);
        expect(encrypted.length).toBe(64);
        expect(Buffer.from(await C.aesCbcDecryptNoPad(key, iv, encrypted)).equals(Buffer.from(plain))).toBe(true);
    });

    it('refuses data that is not whole blocks', async () => {
        await expect(C.aesCbcDecryptNoPad(new Uint8Array(16), new Uint8Array(16), new Uint8Array(17))).rejects.toMatchObject({ code: 'damaged' });
    });

    it('decrypts ECB data', async () => {
        const key = randomBytes(16);
        const plain = randomBytes(16 * 5);
        const encrypted = Buffer.concat([createCipheriv('aes-128-ecb', key, null).setAutoPadding(false).update(plain)]);
        const out = await C.aesEcbDecrypt(new Uint8Array(key), new Uint8Array(encrypted));
        expect(Buffer.from(out).equals(plain)).toBe(true);
    });
});

describe('own AES block encryptor', () => {
    it('matches the FIPS-197 test vectors', () => {
        const block = hex('00112233445566778899aabbccddeeff');
        expect(Buffer.from(C.createAesEncryptor(hex('000102030405060708090a0b0c0d0e0f')).encryptBlock(block)).toString('hex')).toBe('69c4e0d86a7b0430d8cdb78070b4c55a');
        expect(Buffer.from(C.createAesEncryptor(hex('000102030405060708090a0b0c0d0e0f1011121314151617')).encryptBlock(block)).toString('hex')).toBe('dda97ca4864cdfe06eaf70a0ec0d7191');
        expect(Buffer.from(C.createAesEncryptor(hex('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f')).encryptBlock(block)).toString('hex')).toBe('8ea2b7ca516745bfeafc49904b496089');
    });

    it('produces the WinZip little-endian counter keystream', () => {
        const key = randomBytes(32);
        const data = new Uint8Array(randomBytes(100));
        const expected = Buffer.alloc(112);
        const ecb = createCipheriv('aes-256-ecb', key, null).setAutoPadding(false);
        for (let i = 0; i < 7; i++) {
            const counter = Buffer.alloc(16);
            counter.writeUInt32LE(i + 1, 0);
            ecb.update(counter).copy(expected, i * 16);
        }
        const copy = new Uint8Array(data);
        C.createAesEncryptor(new Uint8Array(key)).applyWinZipCounter(copy);
        for (let i = 0; i < 100; i++) expect(copy[i]).toBe(data[i] ^ expected[i]);
    });
});

describe('helpers', () => {
    it('encodes a password as UTF-16LE and UTF-8', () => {
        expect(Array.from(C.utf16le('aé'))).toEqual([0x61, 0, 0xe9, 0]);
        expect(Array.from(C.utf8('é'))).toEqual([0xc3, 0xa9]);
    });

    it('inflates raw deflate, with trailing padding and through the JSZip fallback, and refuses a wrong size', async () => {
        const plain = Buffer.from('hello hello hello hello '.repeat(50));
        const packed = new Uint8Array(Buffer.concat([deflateRawSync(plain), Buffer.from([1, 2, 3, 4, 5])]));
        expect(Buffer.from(await C.inflateRaw(packed, plain.length, 1 << 20, JSZip)).equals(plain)).toBe(true);
        await expect(C.inflateRaw(packed, plain.length - 1, 1 << 20, JSZip)).rejects.toMatchObject({ code: 'damaged' });
        await expect(C.inflateRaw(packed, plain.length, 10, JSZip)).rejects.toMatchObject({ code: 'too-large' });
        const saved = globalThis.DecompressionStream;
        globalThis.DecompressionStream = undefined;
        try {
            expect(Buffer.from(await C.inflateRaw(packed, plain.length, 1 << 20, JSZip)).equals(plain)).toBe(true);
            await expect(C.inflateRaw(packed, plain.length + 5, 1 << 20, JSZip)).rejects.toMatchObject({ code: 'damaged' });
        } finally {
            globalThis.DecompressionStream = saved;
        }
    });

    it('wipes arrays and compares in constant shape', () => {
        const a = new Uint8Array([1, 2, 3]);
        C.wipe(a);
        expect(Array.from(a)).toEqual([0, 0, 0]);
        expect(C.equalBytes(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
        expect(C.equalBytes(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    });
});
