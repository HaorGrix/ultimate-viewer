import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const Fallback = require('../src/webview/fallbackView.js');
const html = readFileSync(join(import.meta.dirname, '..', 'src', 'webview', 'body.html'), 'utf8');

function showWith(bytes, mode) {
    const doc = new JSDOM(`<!DOCTYPE html><html>${html}</body></html>`).window.document;
    Fallback.show(doc, {
        title: 'a.bin', label: 'Binary file', size: bytes ? bytes.length : undefined, reason: null, bytes, mode,
        isJson: false, t: (s) => s, hexDump: () => '', canOpenHex: false,
        actions: { openHex() {}, openAsText() {}, openWithApp() {}, reveal() {} },
    });
    return doc.getElementById('fallback-preview');
}

describe('fallback preview', () => {
    it('is hidden when the file has no bytes, so no empty labelled block is left on the page', () => {
        expect(showWith(new Uint8Array(0), 'text').classList.contains('hidden')).toBe(true);
    });
    it('is shown for a file with content', () => {
        const preview = showWith(Uint8Array.from(Buffer.from('hello')), 'text');
        expect(preview.classList.contains('hidden')).toBe(false);
        expect(preview.textContent).toBe('hello');
    });
});

describe('plain reasons for program errors', () => {
    const UVFallback = require('../src/webview/fallbackView.js');
    const t = (key) => key;

    it('hides the wording of a program error and keeps a sentence the viewer wrote', () => {
        expect(UVFallback.plainReason("Cannot read properties of undefined (reading 'parents')", t)).toMatch(/not what this type of file should hold/);
        expect(UVFallback.plainReason('Unexpected token < in JSON at position 0', t)).toMatch(/not what this type of file should hold/);
        expect(UVFallback.plainReason('The file has no sheets.', t)).toBe('The file has no sheets.');
        expect(UVFallback.plainReason('This file is not a readable SQLite database: database disk image is malformed', t)).toBe('The database is damaged or incomplete, so its tables cannot be read.');
        for (const raw of ['Corrupted zip: can\'t find end of central directory', 'The gzip data is damaged: invalid block type', 'The gzip data is damaged: unexpected EOF']) {
            expect(UVFallback.plainReason(raw, t)).toBe('The compressed data is damaged or incomplete.');
        }
        for (const raw of ['Invalid typed array length: 4294967295', 'Offset is outside the bounds of the DataView', '16385 is out of bounds. Excel supports columns', 'THREE.ThreeMFLoader: Cannot find relationship file', 'XLS Record 0x12 Truncated: 0 < 2', "Expected ',' or '}' after property value in JSON at position 4"]) {
            expect(UVFallback.plainReason(raw, t)).toMatch(/not what this type of file should hold/);
        }
        expect(UVFallback.plainReason('', t)).toBe('The file could not be read.');
    });
});
