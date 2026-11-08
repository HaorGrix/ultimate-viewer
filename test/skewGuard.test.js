import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const web = join(import.meta.dirname, '..', 'src', 'webview');
const load = (window, ...files) => files.forEach((file) => window.eval(readFileSync(join(web, file), 'utf8')));
const SENTENCE = 'Ultimate Viewer was updated and this window still has the old version. Reload the window and try again.';

describe('a window that lacks a script another script needs', () => {
    it('shows one plain sentence and a Reload button on Print, not a TypeError', async () => {
        const { window } = new JSDOM('<!DOCTYPE html><body><button id="p"></button></body>', { runScripts: 'outside-only', pretendToBeVisual: true });
        // The page of an old host: everything but pageRaster.js.
        load(window, 'skewGuard.js', 'i18n.js', 'printCore.js', 'printUi.js');
        expect(window.UVPageRaster).toBeUndefined();
        const posted = [];
        const printer = window.UVPrintUi.create({
            button: window.document.getElementById('p'),
            getName: () => 'a.md',
            source: () => async () => {
                const root = window.document.createElement('div');
                root.innerHTML = '<p>hello</p>';
                return { kind: 'flow', root };
            },
            post: (m) => posted.push(m),
        });
        await printer.run();
        const status = window.document.querySelector('.uv-print-status');
        expect(status.textContent).toContain(SENTENCE);
        expect(status.textContent).not.toMatch(/undefined|Cannot read/);
        const reload = status.querySelector('button.uv-skew-reload');
        expect(reload).not.toBeNull();
        reload.click();
        expect(posted).toContainEqual({ type: 'reloadWindow' });
        expect(posted.some((m) => m.type === 'error')).toBe(false);
    });

    it('translates the sentence', () => {
        const { window } = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' });
        load(window, 'i18n.js', 'skewGuard.js');
        window.UVI18n.setLanguage('bn');
        const posted = [];
        window.UVSkew.banner(window.document, (m) => posted.push(m));
        expect(window.document.querySelector('#uv-skew-banner span').textContent).toMatch(/[\u0980-\u09FF]/);
    });

    it('names the missing globals in a SkewError', () => {
        const { UVSkew } = (() => { const { window } = new JSDOM('', { runScripts: 'outside-only' }); load(window, 'skewGuard.js'); return window; })();
        expect(() => UVSkew.need({ A: 1 }, ['A', 'B'])).toThrow(/old version/);
        try { UVSkew.need({}, ['B']); } catch (error) { expect(UVSkew.isSkew(error)).toBe(true); expect(error.missing).toEqual(['B']); }
        expect(UVSkew.isSkew(new TypeError('x'))).toBe(false);
    });

    it('shows the reload bar once when the host reports the update', () => {
        const { window } = new JSDOM('<!DOCTYPE html><body></body>', { runScripts: 'outside-only' });
        load(window, 'i18n.js', 'skewGuard.js');
        const posted = [];
        window.UVSkew.watch(window, (m) => posted.push(m));
        for (let i = 0; i < 2; i++) window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'updatedOnDisk' } }));
        expect(window.document.querySelectorAll('#uv-skew-banner').length).toBe(1);
        window.document.querySelector('#uv-skew-banner button').click();
        expect(posted).toEqual([{ type: 'reloadWindow' }]);
    });
});

describe('Bengali strings of the guard', () => {
    it('are present for every sentence the guard can show', () => {
        const i18n = require('../src/webview/i18n.js');
        const guard = require('../src/webview/skewGuard.js');
        for (const key of [guard.MESSAGE, guard.BANNER, 'Reload Window']) expect(i18n.DICTIONARY.bn[key], key).toBeTruthy();
    });
});
