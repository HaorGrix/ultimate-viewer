import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const H = require('../src/webview/engines/editors2/hexEditCore.js');
const bytes = (...v) => Uint8Array.from(v);
const throwsCode = (fn, code) => {
    let error = null;
    try { fn(); } catch (e) { error = e; }
    expect(error, 'expected EditError ' + code).toBeInstanceOf(H.EditError);
    expect(error.code).toBe(code);
};

describe('parseHexText', () => {
    it('reads pairs with separators and prefixes', () => {
        expect(Array.from(H.parseHexText('de ad,BE:ef'))).toEqual([0xde, 0xad, 0xbe, 0xef]);
        expect(Array.from(H.parseHexText('0x01 0x02\n0x03'))).toEqual([1, 2, 3]);
    });
    it('rejects bad input', () => {
        throwsCode(() => H.parseHexText(''), 'empty');
        throwsCode(() => H.parseHexText('xyz'), 'not-hex');
        throwsCode(() => H.parseHexText('abc'), 'odd-hex');
        throwsCode(() => H.parseHexText('00 11 22', 2), 'too-big');
        throwsCode(() => H.parseByteValue('0102'), 'too-big');
        expect(H.parseByteValue('0xFF')).toBe(255);
    });
});

describe('edit buffer', () => {
    it('never changes the original and overwrites in place', () => {
        const original = bytes(1, 2, 3, 4);
        const e = H.createEditor(original);
        e.overwrite(1, bytes(9, 9), false);
        expect(Array.from(e.bytes())).toEqual([1, 9, 9, 4]);
        expect(Array.from(original)).toEqual([1, 2, 3, 4]);
    });

    it('inserts, deletes and fills with the right lengths', () => {
        const e = H.createEditor(bytes(1, 2, 3, 4));
        e.insert(2, bytes(7, 8));
        expect(Array.from(e.bytes())).toEqual([1, 2, 7, 8, 3, 4]);
        e.remove(0, 2);
        expect(Array.from(e.bytes())).toEqual([7, 8, 3, 4]);
        e.fill(1, 2, 0xaa);
        expect(Array.from(e.bytes())).toEqual([7, 0xaa, 0xaa, 4]);
        e.insert(e.length, bytes(5));
        expect(e.length).toBe(5);
    });

    it('extends the file when pasted bytes run past the end', () => {
        const e = H.createEditor(bytes(1, 2, 3));
        e.overwrite(2, bytes(8, 9, 10), false);
        expect(Array.from(e.bytes())).toEqual([1, 2, 8, 9, 10]);
        e.undo();
        expect(Array.from(e.bytes())).toEqual([1, 2, 3]);
    });

    it('undoes and redoes every kind of edit back to the original', () => {
        const original = Uint8Array.from({ length: 64 }, (_, i) => i);
        const e = H.createEditor(original);
        e.overwrite(3, bytes(0xff), false);
        e.insert(10, bytes(1, 2, 3));
        e.remove(20, 5);
        e.fill(0, 4, 0);
        const final = Array.from(e.bytes());
        while (e.canUndo()) e.undo();
        expect(Array.from(e.bytes())).toEqual(Array.from(original));
        while (e.canRedo()) e.redo();
        expect(Array.from(e.bytes())).toEqual(final);
        e.undo();
        e.insert(0, bytes(1));
        expect(e.canRedo()).toBe(false);
    });

    it('folds the second hex digit into the same step', () => {
        const e = H.createEditor(bytes(0, 0));
        e.overwrite(0, bytes(0xa0), false);
        e.overwrite(0, bytes(0xab), true);
        expect(e.changes()).toHaveLength(1);
        expect(e.bytes()[0]).toBe(0xab);
        e.undo();
        expect(e.bytes()[0]).toBe(0);
    });

    it('keeps 100 undo steps and reports the older ones', () => {
        const e = H.createEditor(bytes(0));
        for (let i = 0; i < 130; i++) e.insert(0, bytes(i));
        expect(e.changes()).toHaveLength(100);
        expect(e.dropped).toBe(30);
        expect(e.changes()[0].n).toBe(31);
        let undone = 0;
        while (e.canUndo()) { e.undo(); undone++; }
        expect(undone).toBe(100);
        expect(e.length).toBe(31);
        expect(e.modified()).toBe(true);
    });

    it('lists changes with offsets and short previews', () => {
        const e = H.createEditor(Uint8Array.from({ length: 40 }, (_, i) => i));
        e.overwrite(5, bytes(0xee), false);
        e.remove(10, 20);
        const [a, b] = e.changes();
        expect(a).toMatchObject({ kind: 'overwrite', offset: 5, before: '05', after: 'EE' });
        expect(b).toMatchObject({ kind: 'delete', offset: 10, removedLength: 20 });
        expect(b.before).toMatch(/\.\.\. \(20 bytes\)$/);
    });

    it('refuses edits outside the file, empty results and oversize results', () => {
        const e = H.createEditor(bytes(1, 2), { maxBytes: 4, maxOpBytes: 3 });
        throwsCode(() => e.overwrite(5, bytes(1), false), 'range');
        throwsCode(() => e.remove(0, 3), 'range');
        throwsCode(() => e.remove(0, 2), 'empty');
        throwsCode(() => e.insert(0, bytes(1, 2, 3)), 'too-big');
        throwsCode(() => e.fill(0, 4, 1), 'too-big');
        throwsCode(() => e.insert(-1, bytes(1)), 'range');
        expect(Array.from(e.bytes())).toEqual([1, 2]);
    });

    it('refuses empty and oversize files and non-bytes', () => {
        throwsCode(() => H.createEditor(new Uint8Array(0)), 'empty');
        throwsCode(() => H.createEditor(new Uint8Array(5), { maxBytes: 4 }), 'too-big');
        throwsCode(() => H.createEditor('abc'), 'type');
    });

    it('reset returns to the original', () => {
        const e = H.createEditor(bytes(1, 2, 3));
        e.insert(0, bytes(9));
        e.reset();
        expect(Array.from(e.bytes())).toEqual([1, 2, 3]);
        expect(e.modified()).toBe(false);
    });
});

describe('copyName', () => {
    it('keeps the original extension', () => {
        expect(H.copyName('dump.bin')).toBe('dump-edited.bin');
        expect(H.copyName('firmware')).toBe('firmware-edited');
        expect(H.copyName('a.b.dat')).toBe('a.b-edited.dat');
        expect(H.copyName('x/y:z.exe')).toBe('x_y_z-edited.exe');
    });
});
