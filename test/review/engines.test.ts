import { describe, expect, it } from 'vitest';
import { compareBytes, compareOpaque } from '../../src/review/binaryDiff';
import { compareGrids } from '../../src/review/gridDiff';
import { parseDelimited, parseExtractedSheets, splitMarkdownRow } from '../../src/review/gridParse';
import { compareImages, readImageFacts } from '../../src/review/imageInfo';
import { compareJson, parseJson } from '../../src/review/jsonDiff';
import { compareEntries } from '../../src/review/listDiff';
import { compareSqlite, parseSchemaText } from '../../src/review/sqliteDiff';
import { capSummary } from '../../src/review/summary';
import { compareText } from '../../src/review/textDiff';
import { CAPS, type ChangeSummary } from '../../src/review/types';
import { compareUnits, splitUnits } from '../../src/review/unitDiff';

const sizes = { sizeBefore: 1, sizeAfter: 2 };
const names = { nameBefore: 'a/x', nameAfter: 'b/x', ...sizes };

describe('text summary', () => {
    it('is identical for the same text and for empty text', () => {
        expect(compareText('a\nb\n', 'a\nb\n', names).status).toBe('identical');
        expect(compareText('', '', names).status).toBe('identical');
    });

    it('counts changed lines, keeps places and builds a unified diff', () => {
        const r = compareText('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n', names);
        expect(r.status).toBe('changed');
        expect(r.headline).toEqual({ area: 'lines', count: 2 });
        expect(r.groups[0].items).toEqual([
            { change: 'changed', location: 'line 2', before: 'b', after: 'B', place: { kind: 'line', line: 2 } },
            { change: 'added', location: 'line 5', after: 'e', place: { kind: 'line', line: 5 } },
        ]);
        expect(r.unified).toContain('-b\n+B');
    });

    it('reports a removed line after the previous one', () => {
        const r = compareText('a\nb\n', 'a\n', names);
        expect(r.groups[0].items[0]).toMatchObject({ change: 'removed', location: 'after line 1', before: 'b' });
    });

    it('says too large with the cap that was hit', () => {
        const r = compareText('x\n'.repeat(10), 'y\n'.repeat(10), { ...names, limits: { maxLines: 5, maxEdits: 10, maxSteps: 100 } });
        expect(r).toMatchObject({ status: 'too-large', cap: 5, capUnit: 'lines', message: 'Too large to compare.' });
    });

    it('caps the number of listed hunks but keeps the exact count', () => {
        const a = Array.from({ length: 1000 }, (_, i) => `l${i}`);
        const b = a.map((x, i) => (i % 2 === 0 ? `${x}!` : x));
        const r = compareText(a.join('\n'), b.join('\n'), names);
        expect(r.groups[0].total).toBe(500);
        expect(r.groups[0].items).toHaveLength(CAPS.itemsPerGroup);
    });
});

describe('JSON key paths', () => {
    const run = (a: string, b: string): ChangeSummary | null => {
        const x = parseJson(a);
        const y = parseJson(b);
        if (!x.ok || !y.ok) throw new Error('bad json');
        return compareJson(x.value, y.value, 1, 2);
    };

    it('lists added, removed and changed keys with their paths', () => {
        const r = run('{"a":1,"b":{"c":[1,2,3],"d":"x"},"e":true}', '{"a":2,"b":{"c":[1,2],"d":"x","f":null},"g":1}');
        const found = r?.groups[0].items.map((i) => `${i.change} ${i.location}`).sort();
        expect(found).toEqual(['added b.f', 'added g', 'changed a', 'removed b.c[2]', 'removed e']);
        expect(r?.headline).toEqual({ area: 'keys', count: 5 });
    });

    it('is identical for equal documents regardless of key order', () => {
        expect(run('{"a":1,"b":2}', '{"b":2,"a":1}')?.status).toBe('identical');
    });

    it('handles a changed root and quoted keys', () => {
        expect(run('1', '2')?.groups[0].items[0].location).toBe('(root)');
        expect(run('{"a b":1}', '{"a b":2}')?.groups[0].items[0].location).toBe('["a b"]');
    });

    it('returns null above the node or depth limit', () => {
        const wide = JSON.stringify(Array.from({ length: 50 }, (_, i) => i));
        const x = parseJson(wide);
        const y = parseJson(wide.replace('0', '9'));
        if (!x.ok || !y.ok) throw new Error('bad json');
        expect(compareJson(x.value, y.value, 1, 1, { maxNodes: 10, maxDepth: 64 })).toBeNull();
        const deepA = '['.repeat(100) + ']'.repeat(100);
        const deepB = '['.repeat(100) + '1' + ']'.repeat(100);
        const a = parseJson(deepA);
        const b = parseJson(deepB);
        if (!a.ok || !b.ok) throw new Error('bad json');
        expect(compareJson(a.value, b.value, 1, 1, { maxNodes: 1000, maxDepth: 10 })).toBeNull();
    });

    it('rejects text that is not JSON', () => {
        expect(parseJson('{oops').ok).toBe(false);
    });
});

describe('delimited text and sheets', () => {
    it('parses quotes, doubled quotes, line breaks inside cells and a BOM', () => {
        const r = parseDelimited('﻿a,b\n"x,1","he said ""hi"""\n"multi\nline",z\r\n', ',');
        expect(r).toEqual({ ok: true, rows: [['a', 'b'], ['x,1', 'he said "hi"'], ['multi\nline', 'z']] });
        expect(parseDelimited('', ',')).toEqual({ ok: true, rows: [] });
    });

    it('stops with a cap on too many rows or columns', () => {
        expect(parseDelimited('a\n'.repeat(10), ',', { maxRows: 5, maxColumns: 5 })).toEqual({ ok: false, cap: 5, capUnit: 'rows' });
        expect(parseDelimited('a,b,c,d,e,f\n', ',', { maxRows: 5, maxColumns: 5 })).toEqual({ ok: false, cap: 5, capUnit: 'columns' });
    });

    it('splits the extractor markdown rows with escaped pipes', () => {
        expect(splitMarkdownRow('| a | b\\|c | d\\\\e |')).toEqual(['a', 'b|c', 'd\\e']);
    });

    it('reads the sheet text the extractor writes', () => {
        const text = '## Sheet: One\nrange A1:B3 of 3 row(s) x 2 column(s)\n| h1 | h2 |\n| --- | --- |\n| 1 | 2 |\n| 3 | |\n\n## Sheet: Two (hidden)\nrange C2:C2 of 1 row(s) x 1 column(s)\n| x |\n| --- |\n\n## Sheet: Empty\nrange A1:A1 of 0 row(s) x 0 column(s)\n(empty)\n';
        const { sheets } = parseExtractedSheets(text);
        expect(sheets.map((s) => s.name)).toEqual(['One', 'Two', 'Empty']);
        expect(sheets[0].rows).toEqual([['h1', 'h2'], ['1', '2'], ['3', '']]);
        expect(sheets[1].rows).toEqual([[], ['', '', 'x']]);
        expect(sheets[2].rows).toEqual([]);
    });
});

describe('cell-level comparison', () => {
    const sheet = (name: string, rows: string[][]) => ({ name, rows });
    const base = [['id', 'name'], ['1', 'ann'], ['2', 'bob'], ['3', 'cy']];

    it('is identical for the same grid', () => {
        expect(compareGrids([sheet('S', base)], [sheet('S', base)], sizes).status).toBe('identical');
        expect(compareGrids([], [], sizes).status).toBe('identical');
    });

    it('finds a changed cell with old and new value, its place and a mark', () => {
        const next = base.map((r) => [...r]);
        next[2][1] = 'BOB';
        const r = compareGrids([sheet('S', base)], [sheet('S', next)], sizes);
        expect(r.headline).toEqual({ area: 'cells', count: 1 });
        expect(r.groups[0]).toMatchObject({ area: 'cells', label: 'S', total: 1 });
        expect(r.groups[0].items[0]).toEqual({ change: 'changed', location: 'S!B3', before: 'bob', after: 'BOB', place: { kind: 'cell', sheet: 'S', row: 3, col: 2 } });
        expect(r.marks).toEqual([{ sheet: 'S', cells: [[3, 2]] }]);
    });

    it('sees an inserted row as one added row, not as many changed cells', () => {
        const next = [base[0], base[1], ['9', 'new'], base[2], base[3]];
        const r = compareGrids([sheet('S', base)], [sheet('S', next)], sizes);
        expect(r.headline).toEqual({ area: 'mixed', count: 1 });
        expect(r.groups).toHaveLength(1);
        expect(r.groups[0]).toMatchObject({ area: 'rows', total: 1 });
        expect(r.groups[0].items[0]).toMatchObject({ change: 'added', location: 'S!row 3' });
        expect(r.marks).toEqual([{ sheet: 'S', cells: [[3, 1], [3, 2]] }]);
    });

    it('sees removed rows, added and removed cells, and sheets added or removed', () => {
        const next = [['id', 'name', 'extra'], ['1', ''], ['3', 'cy']];
        const r = compareGrids([sheet('S', base), sheet('Old', [['x']])], [sheet('S', next), sheet('New', [['y']])], sizes);
        const areas = r.groups.map((g) => g.area);
        expect(areas).toEqual(['sheets', 'cells', 'rows']);
        expect(r.groups[0].items.map((i) => `${i.change} ${i.location}`)).toEqual(['removed Old', 'added New']);
        const cells = r.groups[1].items.map((i) => `${i.change} ${i.location}`);
        expect(cells).toContain('added S!C1');
        expect(cells).toContain('removed S!B2');
    });

    it('writes locations without a sheet name for a single delimited file', () => {
        const r = compareGrids([sheet('', [['a']])], [sheet('', [['b']])], { ...sizes, single: true });
        expect(r.groups[0].items[0].location).toBe('A1');
        expect(r.groups[0].label).toBeUndefined();
    });

    it('compares by position and says so when the row alignment is too large', () => {
        const rows = (n: number, tag: string) => Array.from({ length: n }, (_, i) => [String(i), `${tag}${i}`]);
        const limits = { maxRows: 1000, maxCells: 1e6, line: { maxLines: 1000, maxEdits: 5, maxSteps: 1e6 } };
        const r = compareGrids([sheet('S', rows(50, 'a'))], [sheet('S', rows(50, 'b'))], { ...sizes, limits });
        expect(r.status).toBe('changed');
        expect(r.message).toMatch(/compared by row position/);
        expect(r.groups[0].total).toBe(50);
    });

    it('refuses a sheet above the row cap', () => {
        const limits = { maxRows: 10, maxCells: 1e6, line: { maxLines: 1000, maxEdits: 100, maxSteps: 1e6 } };
        const r = compareGrids([sheet('S', Array.from({ length: 11 }, () => ['x']))], [sheet('S', [])], { ...sizes, limits });
        expect(r).toMatchObject({ status: 'too-large', cap: 10, capUnit: 'rows' });
    });

    it('caps marks per sheet', () => {
        const a = Array.from({ length: 100 }, () => Array.from({ length: 100 }, () => 'a'));
        const b = Array.from({ length: 100 }, () => Array.from({ length: 100 }, () => 'b'));
        const r = compareGrids([sheet('S', a)], [sheet('S', b)], sizes);
        expect(r.groups[0].total).toBe(10_000);
        expect(r.marks?.[0].cells).toHaveLength(CAPS.cellMarksPerSheet);
    });
});

describe('pages and slides', () => {
    const text = (pages: string[]) => pages.map((p, i) => `--- page ${i + 1} of ${pages.length} ---\n${p}\n`).join('\n');

    it('splits by marker', () => {
        const units = splitUnits(text(['one', 'two\nlines']), 'page');
        expect([...units]).toEqual([[1, 'one'], [2, 'two\nlines']]);
        expect(splitUnits('--- slide 1 of 1 (hidden) ---\nhi', 'slide').get(1)).toBe('hi');
        expect(splitUnits('no markers', 'page').size).toBe(0);
    });

    const compare = (a: string[], b: string[]): ChangeSummary =>
        compareUnits(splitUnits(text(a), 'page'), splitUnits(text(b), 'page'), { noun: 'page', ...names }, text(a), text(b));

    it('is identical when only spacing differs', () => {
        expect(compare(['a  b', 'c'], ['a b', 'c\n']).status).toBe('identical');
    });

    it('lists changed, added and removed pages with the first changed text', () => {
        const r = compare(['same', 'old text', 'gone'], ['same', 'new text', 'gone', 'extra']);
        expect(r.headline).toEqual({ area: 'pages', count: 2, list: [2, 4] });
        expect(r.groups[0].items.map((i) => `${i.change} ${i.location}`)).toEqual(['changed page 2', 'added page 4']);
        expect(r.groups[0].items[0]).toMatchObject({ before: 'old text', after: 'new text', place: { kind: 'page', page: 2 } });
        expect(r.unified).toContain('-old text');
        const removed = compare(['a', 'b'], ['a']);
        expect(removed.groups[0].items[0]).toMatchObject({ change: 'removed', location: 'page 2' });
    });
});

describe('archive entries', () => {
    const entry = (name: string, size: number) => ({ name, size, directory: false });

    it('finds added, removed and resized entries', () => {
        const r = compareEntries([entry('a', 1), entry('b', 2), entry('c', 3)], [entry('a', 1), entry('b', 5), entry('d', 4)], sizes);
        expect(r.groups[0].items.map((i) => `${i.change} ${i.location}`)).toEqual(['changed b', 'removed c', 'added d']);
        expect(r.headline).toEqual({ area: 'entries', count: 3 });
        expect(compareEntries([entry('a', 1)], [entry('a', 1)], sizes).status).toBe('identical');
        expect(compareEntries([], [], sizes).status).toBe('identical');
    });
});

describe('SQLite schema and row counts', () => {
    const text = 'Schema:\nCREATE TABLE users (\n  id INTEGER,\n  name TEXT\n);\nCREATE TABLE "log" (id INTEGER);\n-- index idx_users (definition, never executed)\nCREATE INDEX idx_users ON users(name);\n\n## Table users (2 row(s), 2 column(s)); rows 1-2\n';

    it('reads statements keyed by object', () => {
        const schema = parseSchemaText(text);
        expect([...schema.keys()]).toEqual(['table users', 'table log', 'index idx_users']);
        expect(parseSchemaText('nothing here').size).toBe(0);
    });

    it('reports schema and row-count changes', () => {
        const before = { schema: parseSchemaText(text), tables: [{ name: 'users', rows: 2 }, { name: 'log', rows: 0 }] };
        const afterText = text.replace('name TEXT', 'name TEXT,\n  email TEXT').replace('CREATE TABLE "log" (id INTEGER);\n', '');
        const after = { schema: parseSchemaText(afterText), tables: [{ name: 'users', rows: 7 }] };
        const r = compareSqlite(before, after, 1, 2);
        expect(r.groups.map((g) => g.area)).toEqual(['schema', 'tables']);
        expect(r.groups[0].items.map((i) => `${i.change} ${i.location}`)).toEqual(['changed table users', 'removed table log']);
        expect(r.groups[1].items.map((i) => `${i.change} ${i.location}`)).toEqual(['changed users', 'removed log']);
        expect(compareSqlite(before, before, 1, 1).status).toBe('identical');
    });
});

describe('byte ranges', () => {
    it('finds changed ranges and merges nearby ones', () => {
        const a = new Uint8Array(100);
        const b = new Uint8Array(100);
        b[10] = 1;
        b[14] = 2;
        b[80] = 3;
        const r = compareBytes(a, b);
        expect(r.groups[0].items.map((i) => i.location)).toEqual(['0x0000000a - 0x0000000e (5 bytes)', '0x00000050 - 0x00000050 (1 bytes)']);
        expect(r.groups[0].items[0]).toMatchObject({ before: '00 00 00 00 00', after: '01 00 00 00 02' });
    });

    it('reports growth and shrinkage as a tail', () => {
        const r = compareBytes(new Uint8Array(4), new Uint8Array(8));
        expect(r.groups[0].items[0]).toMatchObject({ change: 'added', location: '0x00000004 - 0x00000007 (4 bytes)' });
        expect(compareBytes(new Uint8Array(8), new Uint8Array(4)).groups[0].items[0].change).toBe('removed');
        expect(compareBytes(new Uint8Array(0), new Uint8Array(0)).status).toBe('identical');
    });

    it('survives garbage and stops at the range cap', () => {
        const a = new Uint8Array(100_000);
        const b = new Uint8Array(100_000);
        for (let i = 0; i < b.length; i += 20) b[i] = 1;
        expect(compareBytes(a, b, { maxScan: 1e9, maxRanges: 100, mergeGap: 8 })).toMatchObject({ status: 'too-large', cap: 100, capUnit: 'ranges' });
        const noise = new Uint8Array(4096).map((_, i) => (i * 131) % 251);
        expect(compareBytes(noise, noise.slice().reverse()).status).toBe('changed');
    });

    it('marks a result partial when the scan limit is below the file size', () => {
        const a = new Uint8Array(100);
        const b = new Uint8Array(100);
        b[5] = 1;
        expect(compareBytes(a, b, { maxScan: 50, maxRanges: 10, mergeGap: 8 }).partial).toBe(true);
    });

    it('compares opaque files by size and hash', async () => {
        const a = new Uint8Array([1, 2, 3]);
        expect((await compareOpaque(a, new Uint8Array([1, 2, 3]))).status).toBe('identical');
        const r = await compareOpaque(a, new Uint8Array([1, 2, 4]));
        expect(r.groups[0].items.map((i) => i.location)).toEqual(['size', 'SHA-256 (first 8 bytes)']);
        expect(r.groups[0].items[1].before).not.toBe(r.groups[0].items[1].after);
    });
});

describe('image facts', () => {
    const png = (w: number, h: number): Uint8Array => {
        const b = new Uint8Array(33);
        b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
        new DataView(b.buffer).setUint32(16, w);
        new DataView(b.buffer).setUint32(20, h);
        return b;
    };

    it('reads PNG, GIF and BMP headers', () => {
        expect(readImageFacts(png(7, 9))).toEqual({ format: 'png', width: 7, height: 9 });
        const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 5, 0, 6, 0]);
        expect(readImageFacts(gif)).toEqual({ format: 'gif', width: 5, height: 6 });
        const bmp = new Uint8Array(26);
        bmp.set([0x42, 0x4d]);
        new DataView(bmp.buffer).setUint32(18, 11, true);
        new DataView(bmp.buffer).setInt32(22, -12, true);
        expect(readImageFacts(bmp)).toEqual({ format: 'bmp', width: 11, height: 12 });
        expect(readImageFacts(new Uint8Array([1, 2, 3]))).toBeNull();
    });

    it('reads a JPEG start-of-frame marker', () => {
        const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 20, 0, 30, 3, 0, 0, 0]);
        expect(readImageFacts(jpeg)).toEqual({ format: 'jpeg', width: 30, height: 20 });
    });

    it('describes a changed picture and ignores an identical one', () => {
        const r = compareImages(png(4, 4), png(8, 4));
        expect(r.headline).toEqual({ area: 'image', count: 1 });
        expect(r.groups[0].items.map((i) => i.location)).toEqual(['dimensions']);
        expect(r.image?.after).toEqual({ format: 'png', width: 8, height: 4 });
        expect(compareImages(png(4, 4), png(4, 4)).status).toBe('identical');
    });
});

describe('capSummary', () => {
    it('trims items to fit and keeps the totals', () => {
        const items = Array.from({ length: 200 }, (_, i) => ({ change: 'changed' as const, location: `row ${i}`, before: 'x'.repeat(300), after: 'y'.repeat(300) }));
        const big: ChangeSummary = { status: 'changed', engine: 'x', headline: { area: 'cells', count: 5000 }, groups: [{ area: 'cells', total: 5000, items }], sizeBefore: 1, sizeAfter: 1 };
        const r = capSummary(big, 20_000);
        expect(JSON.stringify(r).length).toBeLessThanOrEqual(20_000);
        expect(r.trimmed).toBe(true);
        expect(r.groups[0].total).toBe(5000);
        expect(r.headline.count).toBe(5000);
        expect(capSummary(big, 1_000_000)).toBe(big);
    });
});
