// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';

const require = createRequire(import.meta.url);
const dir = join(__dirname, '..', 'src', 'webview', 'engines', 'crypto');
const View = require(join(dir, 'cryptoView.js'));
const Analyze = require(join(dir, 'analyze.js'));
const Registry = require(join(__dirname, '..', 'src', 'webview', 'registry.js'));

const len = (n) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
const tlv = (tag, ...parts) => { const body = Buffer.concat(parts.map((p) => Buffer.from(p))); return Buffer.concat([Buffer.from([tag, ...len(body.length)]), body]); };
const seq = (...p) => tlv(0x30, ...p);
const oid = (bytes) => tlv(6, bytes);

/** A certificate request whose subject name is hostile markup. */
function hostileCsr() {
    const spki = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' });
    const name = seq(tlv(0x31, seq(oid([0x55, 4, 3]), tlv(12, Buffer.from('<img src=x onerror="window.pwned=1">')))));
    const info = seq(tlv(2, [0]), name, spki, tlv(0xa0));
    return new Uint8Array(seq(info, seq(oid([0x2b, 0x65, 0x70])), tlv(3, [0], Buffer.alloc(64))));
}

function setup(bytes, ext) {
    document.body.innerHTML = '<div id="crypto-viewer"><div id="crypto-root"></div></div>';
    const win = Object.assign(window, { UVKeysAnalyze: Analyze, UVSkew: { need: () => undefined } });
    const shown = [];
    const ctx = { fileData: { bytes, ext, originalExt: ext }, t: (k) => k, showPane: (id) => shown.push(id), shown };
    return { win, ctx };
}

describe('certificates and keys view', () => {
    it('inserts file text as text, never as markup, and labels the page', async () => {
        const { win, ctx } = setup(hostileCsr(), 'csr');
        const view = View.createKeysView(ctx, win);
        await view.render();
        const root = document.getElementById('crypto-root');
        expect(root.querySelector('img')).toBeNull();
        expect(window.pwned).toBeUndefined();
        expect(root.textContent).toContain('<img src=x onerror="window.pwned=1">');
        expect(root.querySelector('h1').textContent).toBe('Certificate request');
        expect(root.querySelector('.crypto-body').getAttribute('aria-label')).toBeTruthy();
        root.querySelectorAll('section').forEach((s) => expect(s.getAttribute('aria-labelledby')).toBeTruthy());
        expect(ctx.shown).toEqual(['crypto-viewer']);
        view.destroy();
        expect(root.textContent).toBe('');
    });

    it('shows status as words and an error as an alert for a file that is not a key', async () => {
        const { win, ctx } = setup(new Uint8Array(Buffer.from('plain words only')), 'pem');
        const view = View.createKeysView(ctx, win);
        await view.render();
        expect(document.querySelector('[role="alert"]').textContent).toMatch(/does not hold/);
    });

    it('registers for every type and claims the file only by extension and bytes', async () => {
        const registry = Registry.createRegistry();
        View.registerWith(registry, () => window);
        const entry = registry.get('crypto');
        for (const ext of View.EXTENSIONS) expect(registry.forExtension(ext)).toBe(entry);
        const claim = (ext, bytes) => entry.detect({ fileData: { ext, originalExt: ext, bytes } });
        expect(claim('pem', new Uint8Array(3))).toBe('crypto');
        expect(claim('pdf', new Uint8Array(3))).toBeNull();
        expect(claim('pem', null)).toBeNull();
        expect(entry.detectText({ fileData: { ext: 'sops', bytes: new Uint8Array(3) } })).toBe('crypto');
    });
});
