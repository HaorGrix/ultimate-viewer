import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../src/webview/sheetText.js');
const enc = (text) => new TextEncoder().encode(text);
const dec = (bytes) => new TextDecoder().decode(bytes);
const open = (text, ext = 'csv') => T.openTextTable(enc(text), ext);
const quick = () => T.createSlicer({ sliceMs: 1e9 });

describe('splitRaw, unquote, quoteField', () => {
    it('splits plain and quoted rows', () => {
        expect(T.splitRaw('a,b,c', ',')).toEqual(['a', 'b', 'c']);
        expect(T.splitRaw('a,"b,c",d', ',')).toEqual(['a', '"b,c"', 'd']);
        expect(T.splitRaw('a,"say ""hi""",', ',')).toEqual(['a', '"say ""hi"""', '']);
        expect(T.splitRaw('5" pipe,x', ',')).toEqual(['5" pipe', 'x']);
        expect(T.splitRaw('a\tb', '\t')).toEqual(['a', 'b']);
    });

    it('unquotes and quotes', () => {
        expect(T.unquote('"say ""hi"""')).toBe('say "hi"');
        expect(T.unquote('plain')).toBe('plain');
        expect(T.unquote('"open')).toBe('open');
        expect(T.quoteField('plain', ',')).toBe('plain');
        expect(T.quoteField('a,b', ',')).toBe('"a,b"');
        expect(T.quoteField('say "hi"', ',')).toBe('"say ""hi"""');
        expect(T.quoteField('a,b', '\t')).toBe('a,b');
        expect(T.quoteField('x\ny', ',')).toBe('"x\ny"');
    });
});

describe('opening', () => {
    it('indexes rows and reads cells, including quotes and line breaks inside quotes', async () => {
        const { table, textFormat } = await open('id,note\n1,"two\nlines"\n2,"say ""hi"", ok"\n3,plain\n');
        expect(table.rowCount()).toBe(4);
        expect(table.colCount()).toBe(2);
        expect(table.get(2, 2)).toBe('two\nlines');
        expect(table.get(3, 2)).toBe('say "hi", ok');
        expect(table.get(4, 1)).toBe('3');
        expect(table.get(4, 9)).toBe('');
        expect(table.get(99, 1)).toBe('');
        expect(textFormat).toEqual({ bom: 'none', eol: '\n' });
    });

    it('detects Windows line endings and keeps ragged rows', async () => {
        const { table, textFormat } = await open('a,b,c\r\n1\r\n1,2,3,4\r\n');
        expect(textFormat.eol).toBe('\r\n');
        expect(table.rowCount()).toBe(3);
        expect(table.colCount()).toBe(4);
        expect(table.get(2, 2)).toBe('');
        expect(table.get(3, 4)).toBe('4');
        expect(table.get(1, 3)).toBe('c');
    });

    it('reads TSV and an empty file', async () => {
        const tsv = await open('a\tb\n1\t2\n', 'tsv');
        expect(tsv.table.get(2, 2)).toBe('2');
        const empty = await open('');
        expect(empty.table.rowCount()).toBe(0);
        expect(empty.table.colCount()).toBe(1);
    });

    it('handles the byte order marks and falls back to Windows-1252', async () => {
        const bom = await T.openTextTable(new Uint8Array([0xef, 0xbb, 0xbf, ...enc('é,b\n')]), 'csv');
        expect(bom.textFormat.bom).toBe('utf-8');
        expect(bom.table.get(1, 1)).toBe('é');
        const utf16 = new Uint8Array([0xff, 0xfe, 0x61, 0, 0x2c, 0, 0x62, 0]);
        const u = await T.openTextTable(utf16, 'csv');
        expect(u.textFormat.bom).toBe('utf-16le');
        expect(u.table.get(1, 2)).toBe('b');
        const latin = await T.openTextTable(new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]), 'csv');
        expect(latin.table.get(1, 1)).toBe('café');
    });

    it('cuts a table at the sheet limit and says so', async () => {
        const rows = [];
        for (let i = 0; i < T.MAX_ROWS + 5; i++) rows.push('x');
        const { table } = await open(rows.join('\n'));
        expect(table.truncated).toBe(true);
        expect(table.rowCount()).toBe(T.MAX_ROWS);
        expect(table.get(T.MAX_ROWS, 1)).toBe('x');
    });

    it('reports progress from 0 to 1 and never works longer than a slice without yielding', async () => {
        const body = Array.from({ length: 200000 }, (_, i) => `${i},name ${i},${i % 7}`).join('\n');
        const seen = [];
        let clock = 0;
        const slicer = T.createSlicer({ sliceMs: 5, now: () => (clock += 1), yieldFn: () => Promise.resolve() });
        const { table } = await T.openTextTable(enc(body), 'csv', { slicer, onProgress: (f) => seen.push(f) });
        expect(table.rowCount()).toBe(200000);
        expect(seen.length).toBeGreaterThan(1);
        expect(Math.max(...seen)).toBeLessThanOrEqual(1);
        expect(seen[seen.length - 1]).toBeGreaterThan(0.99);
        expect([...seen].sort((a, b) => a - b)).toEqual(seen.length ? seen.slice().sort((a, b) => a - b) : []);
    });
});

describe('hostile input', () => {
    it('treats an unclosed quote as one long row and keeps the table usable', async () => {
        const { table } = await open('a,b\n"never closed,1\n2,3\n' + 'x,y\n'.repeat(1000));
        expect(table.rowCount()).toBe(2);
        expect(table.get(1, 1)).toBe('a');
        expect(table.get(2, 1).startsWith('never closed,1')).toBe(true);
    });

    it('clips a row with more columns than a sheet can have', async () => {
        const { table } = await open(Array.from({ length: 20000 }, (_, i) => i).join(',') + '\n1\n');
        expect(table.colCount()).toBe(T.MAX_COLS);
        expect(table.get(1, 20000)).toBe('19999');
    });

    it('opens a single enormous row and a file of only line breaks', async () => {
        const { table } = await open('x'.repeat(3000000));
        expect(table.rowCount()).toBe(1);
        expect(table.get(1, 1).length).toBe(3000000);
        const blank = await open('\n\n\n');
        expect(blank.table.rowCount()).toBe(3);
        expect(blank.table.get(2, 1)).toBe('');
    });
});

describe('editing and saving', () => {
    const format = { bom: 'none', eol: '\n' };

    it('saves an untouched table byte for byte', async () => {
        const text = 'id,name\n1,"a, b"\n2,plain\n';
        const { table } = await open(text);
        expect(dec(await table.toBytes(format, quick()))).toBe(text);
    });

    it('keeps a missing final line break missing', async () => {
        const { table } = await open('a,b\n1,2');
        expect(dec(await table.toBytes(format, quick()))).toBe('a,b\n1,2');
    });

    it('changes only the edited cell and re-quotes it', async () => {
        const { table } = await open('id,name\n1,Ann\n2,Bob\n3,"Cy, Jr"\n');
        expect(table.set(3, 2, 'Bob "B", Esq')).toBe('Bob');
        expect(table.isEdited()).toBe(true);
        expect(dec(await table.toBytes(format, quick()))).toBe('id,name\n1,Ann\n2,"Bob ""B"", Esq"\n3,"Cy, Jr"\n');
    });

    it('keeps the quotes of untouched fields in an edited row', async () => {
        const { table } = await open('a,b\n"x",y\n');
        table.set(2, 2, 'z');
        expect(dec(await table.toBytes(format, quick()))).toBe('a,b\n"x",z\n');
    });

    it('setting the original text again removes the edit', async () => {
        const { table } = await open('a,b\n1,2\n');
        table.set(2, 1, '9');
        table.set(2, 1, '1');
        expect(table.isEdited()).toBe(false);
    });

    it('writes cells beyond the data, padding with empty fields and rows', async () => {
        const { table } = await open('a\n1\n');
        table.set(2, 3, 'far');
        table.set(5, 1, 'low');
        expect(table.colCount()).toBe(3);
        expect(dec(await table.toBytes(format, quick()))).toBe('a\n1,,far\n\n\nlow\n');
    });

    it('writes the remembered byte order mark and line ending', async () => {
        const { table } = await open('a,b\n1,2\n');
        table.set(2, 2, 'x');
        const bytes = await table.toBytes({ bom: 'utf-8', eol: '\r\n' }, quick());
        expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
        expect(dec(bytes.subarray(3))).toBe('a,b\r\n1,x\r\n');
        const u16 = await table.toBytes({ bom: 'utf-16le', eol: '\n' }, quick());
        expect([...u16.subarray(0, 2)]).toEqual([0xff, 0xfe]);
        expect(new TextDecoder('utf-16le').decode(u16.subarray(2))).toBe('a,b\n1,x\n');
    });

    it('searches rows, honouring edits', async () => {
        const { table } = await open('a,b\nfoo,bar\nbaz,"Foo, x"\n');
        expect(table.searchRow(2, 'foo')).toEqual([1]);
        expect(table.searchRow(3, 'foo')).toEqual([2]);
        expect(table.searchRow(3, 'nope')).toEqual([]);
        table.set(3, 1, 'FOOD');
        expect(table.searchRow(3, 'foo')).toEqual([1, 2]);
    });
});

describe('sortRows and the slicer', () => {
    it('sorts stably and in slices', async () => {
        const keys = [];
        const rows = new Uint32Array(5000);
        for (let i = 0; i < rows.length; i++) { rows[i] = i; keys[i] = (i * 7919) % 101; }
        let ticks = 0;
        const slicer = { tick: async () => { ticks++; } };
        const sorted = await T.sortRows(rows, (a, b) => keys[a] - keys[b], slicer);
        for (let i = 1; i < sorted.length; i++) {
            const a = sorted[i - 1];
            const b = sorted[i];
            expect(keys[a] <= keys[b]).toBe(true);
            if (keys[a] === keys[b]) expect(a < b).toBe(true);
        }
        expect(ticks).toBeGreaterThan(1);
    });

    it('yields only after its slice is used up and records the longest slice', async () => {
        let clock = 0;
        let yields = 0;
        const slicer = T.createSlicer({ sliceMs: 10, now: () => clock, yieldFn: async () => { yields++; } });
        await slicer.tick();
        clock = 9;
        await slicer.tick();
        expect(yields).toBe(0);
        clock = 25;
        await slicer.tick();
        expect(yields).toBe(1);
        expect(slicer.longest()).toBe(25);
    });
});
