import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const Core = require('../src/webview/engines/packages/pkgCore.js');
const View = require('../src/webview/engines/packages/pkgView.js');

function setup(ext, bytes) {
    const dom = new JSDOM('<div id="pkg-viewer"><div id="pkg-root"></div></div>');
    const win = dom.window;
    win.UVPkgCore = Core;
    let entry = null;
    View.registerWith({ register: (e) => { entry = e; } }, () => win);
    const shown = [];
    const ctx = { t: (k, v) => (v ? k.replace(/\{(\w+)\}/g, (m, n) => String(v[n])) : k), fileData: { ext, bytes }, showPane: (p) => shown.push(p) };
    return { win, entry, ctx, shown };
}

const rec = (n) => { const b = new Uint8Array(2048 * 3); b.set(new TextEncoder().encode('x'.repeat(n)), 0); return b; };

describe('package viewer', () => {
    it('registers every extension the core handles, plus the pane', () => {
        const { entry } = setup('rpm', new Uint8Array(1));
        expect(entry.extensions.slice().sort()).toEqual(Core.EXTENSIONS.slice().sort());
        expect(entry.paneId).toBe('pkg-viewer');
    });
    it('shows an alert with the reason when the file cannot be read', async () => {
        const { win, entry, ctx, shown } = setup('rpm', rec(100));
        await entry.render(ctx);
        expect(shown).toEqual(['pkg-viewer']);
        const alert = win.document.querySelector('[role="alert"]');
        expect(alert.textContent).toMatch(/RPM|file/);
    });
    it('renders tables, filters rows and inserts file text as text', async () => {
        const pak = new Uint8Array(12 + 31 * 6 + 40);
        const dv = new DataView(pak.buffer);
        dv.setUint32(0, 5, true); pak[4] = 1; dv.setUint16(8, 30, true);
        for (let i = 0; i <= 30; i++) { dv.setUint16(12 + i * 6, i === 30 ? 0 : 1000 + i, true); dv.setUint32(14 + i * 6, 12 + 31 * 6 + i, true); }
        const { win, entry, ctx } = setup('pak', pak);
        await entry.render(ctx);
        const doc = win.document;
        expect(doc.querySelector('h3').textContent).toBe('Resources (30)');
        expect(doc.querySelectorAll('tbody tr').length).toBe(30);
        const input = doc.querySelector('input[type="search"]');
        input.value = '1007';
        input.dispatchEvent(new win.Event('input'));
        expect(doc.querySelectorAll('tbody tr').length).toBe(1);
        expect(doc.querySelector('[role="status"]').textContent).toBe('Showing 1 of 1');
        entry.destroy();
        expect(doc.getElementById('pkg-root').children.length).toBe(0);
    });
    it('never turns file names into markup', async () => {
        const json = JSON.stringify({ files: { '<img src=x onerror=alert(1)>': { size: 1, offset: '0' } } });
        const payload = new Uint8Array(4 + json.length); new DataView(payload.buffer).setUint32(0, json.length, true); payload.set(new TextEncoder().encode(json), 4);
        const file = new Uint8Array(8 + payload.length + 4); const dv = new DataView(file.buffer);
        dv.setUint32(0, 4, true); dv.setUint32(4, payload.length + 4, true); dv.setUint32(8, payload.length, true); file.set(payload, 12);
        const { win, entry, ctx } = setup('asar', file);
        await entry.render(ctx);
        expect(win.document.querySelector('img')).toBeNull();
        expect(win.document.querySelector('td').textContent).toContain('<img');
    });
});
