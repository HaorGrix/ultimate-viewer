import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';

const require = createRequire(import.meta.url);
const Flow = require('../src/webview/passwordFlow.js');
const Protection = require('../src/webview/protection.js');
const fixture = (name) => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', 'edge', name)));

function page() {
    const dom = new JSDOM('<!DOCTYPE html><body><div id="host"></div></body>', { pretendToBeVisual: true });
    return { doc: dom.window.document, host: dom.window.document.getElementById('host'), window: dom.window };
}

/** Types into the dialog the flow opened and submits it, once it is on the page and asking. */
async function answer(env, password) {
    for (let i = 0; i < 400; i++) {
        const input = env.doc.getElementById('uv-password-input');
        const form = env.doc.querySelector('.uv-password form');
        if (input && form && !input.readOnly) {
            input.value = password;
            form.dispatchEvent(new env.window.Event('submit', { cancelable: true, bubbles: true }));
            return;
        }
        await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('the dialog never asked');
}

const t = (key, vars) => String(key).replace(/\{(\w+)\}/g, (_, name) => vars[name]);
const run = async (file, name, env, steps) => {
    const bytes = fixture(file);
    const lock = await Protection.detect(JSZip, bytes, name);
    const flow = Flow.run({ lock, bytes, JSZip, doc: env.doc, host: env.host, t });
    for (const step of steps) await step();
    return { flow };
};

describe('password flow', () => {
    it('can unlock the three families and nothing else', async () => {
        for (const [file, name, family] of [['password-protected.docx', 'a.docx', 'office'], ['password-protected.odt', 'a.odt', 'opendocument'], ['aes256.zip', 'a.zip', 'zip']]) {
            const lock = await Protection.detect(JSZip, fixture(file), name);
            expect(lock.family).toBe(family);
            expect(Flow.canUnlock(lock)).toBe(true);
        }
        expect(Flow.canUnlock({ family: 'database' })).toBe(false);
        expect(Flow.canUnlock(null)).toBe(false);
    });

    it('asks again after a wrong password, then unlocks, and leaves nothing on the page', async () => {
        const env = page();
        const result = await (await run('aes256.zip', 'a.zip', env, [() => answer(env, 'nope'), () => new Promise((r) => setTimeout(r, 300)), () => answer(env, 'secret')])).flow;
        expect(result.status).toBe('unlocked');
        expect(env.doc.querySelector('.uv-password')).toBeNull();
        expect(env.doc.body.innerHTML).not.toContain('secret');
        expect(result.bytes[0]).toBe(0x50);
    });

    it('shows the wrong-password line before asking again', async () => {
        const env = page();
        const { flow } = await run('password-protected.odt', 'a.odt', env, [() => answer(env, 'nope')]);
        for (let i = 0; i < 400 && !/incorrect/.test(env.doc.querySelector('.uv-password-status')?.textContent || ''); i++) await new Promise((r) => setTimeout(r, 25));
        expect(env.doc.querySelector('.uv-password-status').textContent).toBe('The password is incorrect. Try again.');
        env.doc.querySelector('.uv-password button[type=button]').click();
        expect((await flow).status).toBe('cancelled');
    });

    it('ends as cancelled on Cancel and on Escape', async () => {
        for (const how of ['button', 'escape']) {
            const env = page();
            const { flow } = await run('aes128.zip', 'a.zip', env, []);
            for (let i = 0; i < 100 && !env.doc.querySelector('.uv-password'); i++) await new Promise((r) => setTimeout(r, 5));
            if (how === 'button') env.doc.querySelector('.uv-password button[type=button]').click();
            else env.doc.querySelector('.uv-password').dispatchEvent(new env.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            expect((await flow).status).toBe('cancelled');
            expect(env.doc.querySelector('.uv-password')).toBeNull();
        }
    });

    it('fails with the reason, and never shows a dialog, for an encryption it cannot open', async () => {
        const env = page();
        const result = await (await run('odf14-argon2.odt', 'a.odt', env, [])).flow;
        expect(result.status).toBe('failed');
        expect(result.message).toContain('ODF 1.4');
        expect(env.doc.querySelector('.uv-password')).toBeNull();
    });
});
