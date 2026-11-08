import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const i18n = require('../src/webview/i18n.js');
const dir = join(import.meta.dirname, '..', 'src', 'webview');

/** Every English message a password module can throw, found in the source, must have a Bengali entry. */
describe('password messages are translated', () => {
    const files = ['cryptoCore.js', 'cryptoOffice.js', 'cryptoOdf.js', 'cryptoZip.js', 'passwordFlow.js', 'passwordPrompt.js'];
    const messages = new Set();
    for (const name of files) {
        const source = readFileSync(join(dir, name), 'utf8');
        for (const m of source.matchAll(/(?:CryptoError\('[a-z-]+',|unsupported\(|damaged = \(\) => new CryptoError\('damaged',)\s*'((?:[^'\\]|\\.)*)'/g)) messages.add(m[1].replace(/\\'/g, "'"));
        for (const m of source.matchAll(/(?:\bt\(|\bbusy\(|message = |: )'((?:[^'\\]|\\.)*(?:password|Password|archive|Open|Cancel)[^'\\]*)'/g)) {
            if (/^[A-Z][^.]*[.!?]?$/.test(m[1]) && m[1].length > 6) messages.add(m[1].replace(/\\'/g, "'"));
        }
    }
    it('finds the messages', () => {
        expect(messages.size).toBeGreaterThan(15);
    });
    for (const key of [...messages].filter((m) => /[ .]/.test(m) && !/^[a-z-]+$/.test(m))) {
        it(`has Bengali for: ${key.slice(0, 70)}`, () => {
            expect(i18n.DICTIONARY.bn[key], key).toBeTruthy();
        });
    }
});
