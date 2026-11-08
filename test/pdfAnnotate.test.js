/* global AbortController, AbortSignal */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const core = require('../src/webview/pdfAnnotateCore.js');

describe('highlight palette', () => {
    it('keeps black text readable on every colour (7:1, WCAG AAA)', () => {
        for (const colour of core.PALETTE) expect(core.contrastRatio('#000000', colour.value), colour.name).toBeGreaterThanOrEqual(7);
    });
    it('uses the colour names pdf.js knows, with distinct values, and builds its list string', () => {
        expect(core.PALETTE.map((c) => c.name)).toEqual(['yellow', 'green', 'blue', 'pink', 'red']);
        expect(new Set(core.PALETTE.map((c) => c.value)).size).toBe(core.PALETTE.length);
        expect(core.highlightColorString()).toBe('yellow=#FFFF98,green=#53FFBC,blue=#80EBFF,pink=#FFCBE6,red=#FF6F7B');
    });
    it('computes contrast the WCAG way', () => {
        expect(core.contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
        expect(core.contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
    });
});

describe('decideEditing', () => {
    const MB = 1024 * 1024;
    it('allows a requested edit within the size cap', () => {
        expect(core.decideEditing({ requested: true, size: 5 * MB })).toEqual({ editable: true, reason: null });
        expect(core.decideEditing({ requested: true, size: 100 * MB })).toEqual({ editable: true, reason: null });
    });
    it('refuses a PDF over 100 MB with a reason', () => {
        expect(core.decideEditing({ requested: true, size: 100 * MB + 1 })).toEqual({ editable: false, reason: 'too-large' });
    });
    it('honours a lower limit from the host', () => {
        expect(core.decideEditing({ requested: true, size: 30 * MB, limit: 20 * MB }).reason).toBe('too-large');
    });
    it('keeps a streamed file read-only and says why', () => {
        expect(core.decideEditing({ requested: true, size: null })).toEqual({ editable: false, reason: 'streamed' });
    });
    it('stays quiet when editing was never requested', () => {
        expect(core.decideEditing({ requested: false, size: 1 })).toEqual({ editable: false, reason: null });
    });
    it('trusts the size reason the host already gave', () => {
        expect(core.decideEditing({ requested: false, size: null, blocked: 'too-large' }).reason).toBe('too-large');
    });
});

describe('checkImageFile', () => {
    it('takes PNG, JPEG, WebP and GIF up to 10 MB', () => {
        for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif']) expect(core.checkImageFile({ type, size: 1000 })).toBeNull();
        expect(core.checkImageFile({ type: 'image/png', size: 10 * 1024 * 1024 })).toBeNull();
    });
    it('refuses other types (SVG can carry script), oversize and empty files', () => {
        expect(core.checkImageFile({ type: 'image/svg+xml', size: 100 })).toBe('type');
        expect(core.checkImageFile({ type: '', size: 100 })).toBe('type');
        expect(core.checkImageFile(null)).toBe('type');
        expect(core.checkImageFile({ type: 'image/png', size: 10 * 1024 * 1024 + 1 })).toBe('size');
        expect(core.checkImageFile({ type: 'image/png', size: 0 })).toBe('empty');
    });
});

describe('event bus', () => {
    it('calls listeners in order, supports once, off and abort signals', () => {
        const bus = core.createEventBus();
        const seen = [];
        const a = (d) => seen.push('a' + d);
        bus.on('x', a);
        bus.on('x', (d) => seen.push('b' + d));
        bus.on('x', (d) => seen.push('once' + d), { once: true });
        bus.dispatch('x', 1);
        bus.dispatch('x', 2);
        bus.off('x', a);
        bus.dispatch('x', 3);
        expect(seen).toEqual(['a1', 'b1', 'once1', 'a2', 'b2', 'b3']);
        const controller = new AbortController();
        bus.on('y', () => seen.push('y'), { signal: controller.signal });
        bus.dispatch('y');
        controller.abort();
        bus.dispatch('y');
        expect(seen.filter((s) => s === 'y')).toHaveLength(1);
    });
    it('ignores events nobody listens to', () => {
        expect(() => core.createEventBus().dispatch('nothing', {})).not.toThrow();
    });
});

describe('verifyIncrementalSave', () => {
    const original = new TextEncoder().encode('%PDF-1.7\nbody\n%%EOF\n');
    const append = (extra) => { const out = new Uint8Array(original.length + extra.length); out.set(original); out.set(new TextEncoder().encode(extra), original.length); return out; };
    it('accepts the original bytes followed by an update that ends with an EOF marker', async () => {
        expect(await core.verifyIncrementalSave(original, append('1 0 obj\n<<>>\nendobj\n%%EOF\n'))).toEqual({ ok: true, reason: null });
        expect(await core.verifyIncrementalSave(original, original)).toEqual({ ok: true, reason: null });
    });
    it('rejects a result that changed an original byte, is shorter, or has no EOF marker', async () => {
        const changed = append('x\n%%EOF\n');
        changed[3] = 0x58;
        expect((await core.verifyIncrementalSave(original, changed)).reason).toBe('changed');
        expect((await core.verifyIncrementalSave(original, original.subarray(0, 10))).reason).toBe('shorter');
        expect((await core.verifyIncrementalSave(original, append('trailing garbage'))).reason).toBe('no-eof');
    });
    it('compares large files in chunks and yields between them', async () => {
        const big = new Uint8Array(core.VERIFY_CHUNK * 2 + 10).fill(7);
        const saved = new Uint8Array(big.length + 7);
        saved.set(big);
        saved.set(new TextEncoder().encode('\n%%EOF\n'), big.length);
        let yields = 0;
        expect((await core.verifyIncrementalSave(big, saved, async () => { yields += 1; })).ok).toBe(true);
        expect(yields).toBe(2);
        saved[core.VERIFY_CHUNK + 5] = 8;
        expect((await core.verifyIncrementalSave(big, saved)).reason).toBe('changed');
    });
});

describe('old-browser shim', () => {
    it('adds AbortSignal.any where it is missing and aborts with the first signal', () => {
        const original = AbortSignal.any;
        delete AbortSignal.any;
        try {
            new Function(readFileSync(join(__dirname, '..', 'src', 'webview', 'pdfPolyfills.js'), 'utf8'))();
            expect(typeof AbortSignal.any).toBe('function');
            const a = new AbortController();
            const b = new AbortController();
            const combined = AbortSignal.any([a.signal, b.signal]);
            expect(combined.aborted).toBe(false);
            b.abort('why');
            expect(combined.aborted).toBe(true);
            expect(combined.reason).toBe('why');
            expect(AbortSignal.any([AbortSignal.abort('done')]).aborted).toBe(true);
        } finally {
            AbortSignal.any = original;
        }
    });
});

describe('hand-written sample PDFs', () => {
    it('are well formed: header, xref offsets that point at objects, EOF marker', async () => {
        const { formPdf, hostilePdf } = await import('../scripts/pdf-samples.mjs');
        for (const bytes of [formPdf(), hostilePdf()]) {
            const text = bytes.toString('latin1');
            expect(text.startsWith('%PDF-1.7')).toBe(true);
            expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
            const xrefAt = Number(/startxref\n(\d+)/.exec(text)[1]);
            expect(text.slice(xrefAt, xrefAt + 4)).toBe('xref');
            const entries = [...text.slice(xrefAt).matchAll(/(\d{10}) 00000 n /g)].map((m) => Number(m[1]));
            entries.forEach((offset, index) => expect(text.slice(offset).startsWith(`${index + 1} 0 obj`)).toBe(true));
        }
    });
    it('the hostile file carries JavaScript actions, the form file does not', async () => {
        const { formPdf, hostilePdf } = await import('../scripts/pdf-samples.mjs');
        expect(hostilePdf().toString('latin1')).toMatch(/\/S \/JavaScript/);
        expect(formPdf().toString('latin1')).not.toMatch(/JavaScript/);
    });
});
