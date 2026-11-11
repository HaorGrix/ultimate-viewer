import { describe, it, expect } from 'vitest';
import { require, W, SCRIPTS, bytesEqual } from './helpers.js';

const codec = require(W('engines', 'text', 'textCodec.js'));
const tree = require(W('engines', 'text', 'treeEditFormats.js'));
const hex = require(W('engines', 'editors2', 'hexEditCore.js'));

const MB20 = 20 * 1024 * 1024;
const timed = (fn) => { const t = performance.now(); const value = fn(); return { value, ms: performance.now() - t }; };
const csv = () => {
    const row = `1234,"${SCRIPTS.bengali}",${SCRIPTS.cjk.replace(/ /g, '_')},9.99,2026-11-11\r\n`;
    const head = 'id,name,tag,price,date\r\n';
    return new TextEncoder().encode(head + row.repeat(Math.ceil(MB20 / row.length)));
};

describe('Large files stay responsive (time budgets are for a CI machine under load)', () => {
    it('20 MB CSV: detect, decode, edit one cell, re-encode in CRLF, bytes outside the edit untouched', () => {
        const original = csv();
        expect(original.length).toBeGreaterThan(MB20);
        const total = timed(() => {
            const info = codec.detect(original);
            const split = codec.splitBreaks(codec.decode(original, info));
            const text = split.text.replace('\n1234,', '\n9999,');
            return codec.encode(text, { encoding: info.encoding, bom: info.bom, breaks: split.breaks, dominant: split.dominant });
        });
        expect(total.ms, `edit+save of 20 MB took ${Math.round(total.ms)} ms`).toBeLessThan(4000);
        const out = total.value;
        expect(out.length).toBe(original.length);
        let diffs = 0;
        for (let i = 0; i < out.length && diffs < 10; i += 1) if (out[i] !== original[i]) diffs += 1;
        expect(diffs).toBe(4);
    });
    it('JSON: 20 MB is refused in the tree with a plain pointer to Code mode; 2.5 MB edits inside the budget and the rest is byte exact', () => {
        const item = `{"id":1,"name":"${SCRIPTS.arabic}","ok":true},`;
        const build = (bytes) => '{"first":"a","items":[' + item.repeat(Math.ceil(bytes / item.length)) + '{"id":0}]}';
        const huge = tree.setValue(build(MB20), 'json', ['first'], { type: 'string', value: 'b' });
        expect(huge.ok).toBe(false);
        expect(huge.error).toMatch(/too large to edit in the tree\. Use Code mode/);
        const text = build(2.5 * 1024 * 1024 * 0.4);
        const r = timed(() => tree.setValue(text, 'json', ['first'], { type: 'string', value: 'b' }));
        expect(r.value.ok, r.value.error).toBe(true);
        expect(r.ms, `tree edit of ${Math.round(text.length / 1024)} KB took ${Math.round(r.ms)} ms`).toBeLessThan(3000);
        expect(r.value.text.length).toBe(text.length);
        expect(r.value.text.slice(11)).toBe(text.slice(11));
    });
    it('20 MB binary: a hex edit, undo and reset are instant and exact', () => {
        const original = new Uint8Array(MB20).map((_, i) => (i * 13) & 255);
        const ed = hex.createEditor(original, { maxBytes: MB20 + 1024 });
        const r = timed(() => { ed.overwrite(MB20 - 5, Uint8Array.of(1, 2, 3)); ed.undo(); ed.redo(); ed.undo(); });
        expect(r.ms).toBeLessThan(1500);
        expect(bytesEqual(ed.bytes(), original)).toBe(true);
    });
});
