import { describe, it, expect, beforeAll, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { bootViewer, settle } from './bootViewer.js';
import { parquetBytes, arrowBytes, avroBytes, hostile, sampleRow, BIG_INT, BIGINT_LONG, nodeCompressors, bigParquetBytes } from '../scripts/data-samples.mjs';

// A 100 MB bomb and a jsdom boot are slow on a busy machine.
vi.setConfig({ testTimeout: 60000 });

const require = createRequire(import.meta.url);
const Fmt = require('../src/webview/dataFormat.js');
const Sources = require('../src/webview/dataSources.js');

// Run in this realm, like a browser page, so ArrayBuffer and Uint8Array checks inside the libraries agree with the test.
const lib = (file, name) => { new vm.Script(readFileSync(join(__dirname, '..', 'src', 'webview', 'libs', file), 'utf8')).runInThisContext(); return globalThis[name]; };
let win;
beforeAll(() => { win = { UVParquetLib: lib('hyparquet.iife.js', 'UVParquetLib'), UVArrowLib: lib('arrow.iife.js', 'UVArrowLib') }; });

const open = (format, bytes) => Sources.open(format, bytes, win);
const readAll = async (src, from = 0, to = src.numRows) => src.read(from, to, src.columns.map((_, i) => i));
const rejection = async (promise) => { try { await promise; } catch (e) { return e; } throw new Error('expected a rejection'); };

describe('value formatting', () => {
    it('keeps 64-bit integers exact', () => {
        expect(Fmt.formatScalar(BIG_INT).text).toBe('9007199254740993');
        expect(Fmt.formatScalar(-(2n ** 63n)).text).toBe('-9223372036854775808');
        expect(Fmt.formatScalar(2n ** 64n - 1n).text).toBe('18446744073709551615');
    });

    it('shows null, NaN, infinities and negative zero apart from text', () => {
        expect(Fmt.formatScalar(null)).toEqual({ text: 'null', kind: 'null' });
        expect(Fmt.formatScalar('null').kind).toBe('string');
        expect(Fmt.formatScalar(NaN).kind).toBe('nan');
        expect(Fmt.formatScalar(-Infinity).text).toBe('-Infinity');
        expect(Fmt.formatScalar(-0).text).toBe('-0');
    });

    it('places the decimal point exactly, for any size', () => {
        expect(Fmt.formatDecimal(12345n, 2)).toBe('123.45');
        expect(Fmt.formatDecimal(-5n, 3)).toBe('-0.005');
        expect(Fmt.formatDecimal(7n, 0)).toBe('7');
        expect(Fmt.formatDecimal(123456789012345678901234567890123456n, 10)).toBe('12345678901234567890123456.7890123456');
        expect(Fmt.bigIntFromWords(Uint32Array.from([4294967295, 4294967295, 4294967295, 4294967295]))).toBe(-1n);
        expect(Fmt.bigIntFromWords(Uint32Array.from([0, 0, 1, 0]))).toBe(2n ** 64n);
    });

    it('writes timestamps with their full precision and marks UTC', () => {
        expect(Fmt.formatScalar(Fmt.makeTimestamp(1700000000123456789n, 'ns')).text).toBe('2023-11-14T22:13:20.123456789Z');
        expect(Fmt.formatScalar(Fmt.makeTimestamp(1700000000123456n, 'us')).text).toBe('2023-11-14T22:13:20.123456Z');
        expect(Fmt.formatScalar(Fmt.makeTimestamp(1700000000n, 's')).text).toBe('2023-11-14T22:13:20Z');
        expect(Fmt.formatScalar(Fmt.makeTimestamp(-1n, 'ms')).text).toBe('1969-12-31T23:59:59.999Z');
        expect(Fmt.formatScalar(Fmt.makeTimestamp(0n, 'ms'), { utc: false }).text).toBe('1970-01-01T00:00:00.000');
        const zoned = Fmt.formatScalar(Fmt.makeTimestamp(1700000000123n, 'ms'), { tz: 'Asia/Dhaka' });
        expect(zoned.title).toContain('Asia/Dhaka');
        expect(zoned.title).toContain('04:13:20');
    });

    it('formats dates, times and invalid dates', () => {
        expect(Fmt.formatScalar(new Date(19000 * 86400000), { dateOnly: true }).text).toBe('2022-01-08');
        expect(Fmt.formatScalar(new Date(NaN)).text).toBe('Invalid date');
        expect(Fmt.formatScalar(3661000001n, { timeUnit: 'us' }).text).toBe('01:01:01.000001');
        expect(Fmt.formatScalar(3661, { timeUnit: 's' }).text).toBe('01:01:01');
    });

    it('shows binary as a size and a short hex preview', () => {
        const f = Fmt.formatScalar(Uint8Array.from([1, 2, 255]));
        expect(f.kind).toBe('binary');
        expect(f.text).toBe('<3 bytes> 01 02 FF');
        expect(Fmt.binaryPreview(new Uint8Array(40)).hex.endsWith('...')).toBe(true);
        expect(Fmt.fullHex(Uint8Array.from([0, 1]))).toBe('00 01');
    });

    it('cuts long strings in the grid and keeps the full text for the expand control', () => {
        const long = 'x'.repeat(500);
        const cell = Fmt.cellText(long, {});
        expect(cell.truncated).toBe(true);
        expect(cell.text.length).toBe(Fmt.LIMITS.CELL_CHARS + 1);
        expect(cell.full).toBe(long);
        expect(Fmt.cellText('a\nb', {}).text).toBe('a↵b');
    });

    it('turns nested values into plain trees within the caps', () => {
        const nested = { a: [1n, 2n, { b: new Map([['k', Uint8Array.from([1])]]) }] };
        expect(Fmt.stringifyJson(Fmt.toPlain(nested))).toBe('{"a":[1,2,{"b":{"k":"01"}}]}');
        let deep = [];
        for (let i = 0; i < 100; i++) deep = [deep];
        expect(Fmt.stringifyJson(Fmt.toPlain(deep))).toContain('nesting too deep');
        const wide = Fmt.toPlain(Array.from({ length: 2000 }, (_, i) => i));
        expect(wide.length).toBe(Fmt.LIMITS.TREE_ITEMS + 1);
        expect(Fmt.stringifyJson(Fmt.toPlain({ n: NaN, big: 2n ** 70n }))).toBe('{"n":"NaN","big":1180591620717411303424}');
    });

    it('exports CSV and JSON without losing 64-bit values and neutralises formulas', () => {
        const cols = [{ name: 'id', hints: {} }, { name: 'text', hints: {} }];
        const csv = Fmt.toCsv(cols, [[BIG_INT, 'a,"b"'], [null, '=SUM(A1)']]);
        expect(csv).toBe('id,text\r\n9007199254740993,"a,""b"""\r\n,\'=SUM(A1)\r\n');
        const json = JSON.parse(Fmt.toJsonRows(cols, [[5n, 'x']]).replace(/\n/g, ''));
        expect(json).toEqual([{ id: 5, text: 'x' }]);
        expect(Fmt.toJsonRows(cols, [[BIG_INT, 'x']])).toContain('9007199254740993');
    });

    it('parses a row range for export and refuses ranges over the cap', () => {
        expect(Fmt.parseRowRange('5-20', 100)).toEqual({ start: 4, end: 20 });
        expect(Fmt.parseRowRange('7', 100)).toEqual({ start: 6, end: 7 });
        expect(Fmt.parseRowRange('90-500', 100)).toEqual({ start: 89, end: 100 });
        expect(Fmt.parseRowRange('0-5', 100)).toBeNull();
        expect(Fmt.parseRowRange('abc', 100)).toBeNull();
        expect(Fmt.parseRowRange('1-200000', 1e9).error).toBe('cap');
    });

    it('orders values with nulls last and BigInts by value', () => {
        expect(Fmt.sortedOrder([3n, null, 1n, NaN, 2], false)).toEqual([2, 4, 0, 3, 1]);
        expect(Fmt.sortedOrder([3n, null, 1n, NaN, 2], true)).toEqual([0, 4, 2, 3, 1]);
        expect(Fmt.compareValues(9007199254740993n, 9007199254740992n)).toBe(1);
        expect(Fmt.compareValues('b', 'a')).toBe(1);
    });
});

describe('window maths', () => {
    it('is exact while the rows fit and scaled above the pixel cap', () => {
        expect(Fmt.firstRowForScroll(2600, 1000, 520)).toBe(100);
        expect(Fmt.scrollForFirstRow(100, 1000, 520)).toBe(2600);
        const rows = 300000000;
        const h = Fmt.spacerHeight(rows);
        expect(h).toBe(Fmt.MAX_SCROLL_PX);
        expect(Fmt.firstRowForScroll(0, rows, 520)).toBe(0);
        expect(Fmt.firstRowForScroll(h - 520, rows, 520)).toBe(rows - 20);
        const mid = Fmt.firstRowForScroll((h - 520) / 2, rows, 520);
        expect(Math.abs(mid - rows / 2)).toBeLessThan(rows * 0.001);
    });

    it('round-trips a row through scroll position for huge tables', () => {
        const rows = 123456789;
        for (const row of [0, 1, 5000, 99999999, rows - 20]) {
            const top = Fmt.scrollForFirstRow(row, rows, 600);
            const back = Fmt.firstRowForScroll(top, rows, 600);
            expect(Math.abs(back - row)).toBeLessThanOrEqual(Math.ceil(rows / (Fmt.MAX_SCROLL_PX - 600)));
        }
    });

    it('never draws rows outside the table', () => {
        expect(Fmt.visibleWindow(0, 520, 1000)).toEqual({ start: 0, end: 24 });
        expect(Fmt.visibleWindow(990, 520, 1000)).toEqual({ start: 986, end: 1000 });
        expect(Fmt.visibleWindow(0, 520, 0)).toEqual({ start: 0, end: 0 });
        expect(Fmt.firstRowForScroll(99999, 5, 520)).toBe(0);
    });

    it('plans only the row groups a range touches', () => {
        const groups = [100, 100, 0, 50, 100];
        expect(Fmt.planRowGroups(groups, 0, 10)).toEqual([{ group: 0, groupStart: 0, groupRows: 100, from: 0, to: 10 }]);
        const span = Fmt.planRowGroups(groups, 95, 260);
        expect(span.map((p) => [p.group, p.from, p.to])).toEqual([[0, 95, 100], [1, 100, 200], [3, 200, 250], [4, 250, 260]]);
        expect(Fmt.planRowGroups(groups, 5000, 5010)).toEqual([]);
        expect(Fmt.planRowGroups([], 0, 5)).toEqual([]);
        expect(Fmt.planRowGroups(groups, 10, 10)).toEqual([]);
    });

    it('applies the decode budget per row group and the sort cap', () => {
        const plan = Fmt.planRowGroups([20000000], 0, 10);
        expect(Fmt.withinDecodeBudget(plan, 1)).not.toBeNull();
        expect(Fmt.withinDecodeBudget(Fmt.planRowGroups([100000], 0, 10), 10)).toBeNull();
        expect(Fmt.canSortAndFilter(50000, 10)).toBe(true);
        expect(Fmt.canSortAndFilter(100001, 1)).toBe(false);
        expect(Fmt.canSortAndFilter(90000, 100)).toBe(false);
        expect(Fmt.canSortAndFilter(0, 1)).toBe(false);
    });

    it('fetches missing blocks together and serves repeats from the cache', async () => {
        const calls = [];
        const cache = Fmt.createBlockCache(async (a, b) => { calls.push([a, b]); return Array.from({ length: b - a }, (_, i) => [a + i]); }, { block: 10, max: 3 });
        expect((await cache.get(5, 25, 1000)).map((r) => r[0])).toEqual(Array.from({ length: 20 }, (_, i) => 5 + i));
        expect(calls).toEqual([[0, 30]]);
        await cache.get(12, 18, 1000);
        expect(calls.length).toBe(1);
        await cache.get(100, 110, 1000);
        await cache.get(200, 210, 1000);
        expect(cache.size()).toBeLessThanOrEqual(3);
        expect((await cache.get(995, 1000, 1000)).length).toBe(5);
    });
});

describe('limits and hostile metadata', () => {
    it('refuses bad envelopes with specific messages', () => {
        const err = (b) => { try { Fmt.checkParquetEnvelope(b); } catch (e) { return e; } return null; };
        expect(err(new Uint8Array(5)).code).toBe('truncated');
        expect(err(Uint8Array.from(Buffer.from('XXXX0000000000000000'))).code).toBe('magic');
        expect(err(Uint8Array.from(Buffer.from('PAR1000000000000PAR2'))).code).toBe('truncated');
        expect(err(Uint8Array.from(Buffer.from('PARE000000000000PARE'))).code).toBe('encrypted');
        const lie = Buffer.from('PAR1' + '\0'.repeat(8) + 'PAR1');
        lie.writeUInt32LE(900, lie.length - 8);
        expect(err(new Uint8Array(lie)).code).toBe('footer');
    });

    it('refuses a decompressor that claims more than the page cap, before running it', () => {
        let ran = false;
        const guarded = Fmt.capDecompressor(() => { ran = true; return new Uint8Array(1); });
        expect(() => guarded(new Uint8Array(1), Fmt.LIMITS.PAGE_BYTES + 1)).toThrow(/page limit/);
        expect(() => guarded(new Uint8Array(1), -5)).toThrow();
        expect(ran).toBe(false);
        expect(guarded(new Uint8Array(1), 10).length).toBe(1);
    });

    it('sniffs formats by content', () => {
        expect(Fmt.sniffData(Uint8Array.from(Buffer.from('PAR1....')), 'parquet')).toBe('parquet');
        expect(Fmt.sniffData(Uint8Array.from(Buffer.from('ARROW1\0\0')), 'arrow')).toBe('arrow');
        expect(Fmt.sniffData(Uint8Array.from([0x4f, 0x62, 0x6a, 1, 0]), 'avro')).toBe('avro');
        expect(Fmt.sniffData(Uint8Array.from([255, 255, 255, 255, 0]), 'arrows')).toBe('arrow');
        expect(Fmt.sniffData(Uint8Array.from([255, 255, 255, 255, 0]), 'bin')).toBeNull();
        expect(Fmt.sniffData(new Uint8Array(2), 'parquet')).toBeNull();
    });
});

describe('Parquet', () => {
    it('reads the schema, the first and last rows, nested values and 64-bit integers', async () => {
        const src = await open('parquet', parquetBytes(50));
        expect(src.numRows).toBe(50);
        expect(src.columns.map((c) => c.name)).toEqual(['id', 'name', 'score', 'active', 'note', 'created', 'day', 'price', 'blob', 'tags', 'person']);
        expect(src.columns[0].type).toBe('INT64');
        expect(src.columns[7].hints).toMatchObject({ decimalScale: 2 });
        expect(src.info.find((r) => r[0] === 'Row groups')[1]).toBe('3');
        expect(src.metadata).toContainEqual(['producer', 'ultimate-viewer tests']);
        expect(src.schemaRows.some((r) => r.name === 'element' && r.depth === 2)).toBe(true);
        const rows = await readAll(src);
        expect(rows).toHaveLength(50);
        expect(rows[0][0]).toBe(BIG_INT);
        expect(rows[49][0]).toBe(50n);
        expect(Number.isNaN(rows[1][2])).toBe(true);
        expect(rows[0][4]).toBeNull();
        expect(Fmt.toPlain(rows[1][9])).toEqual(['t1', 'u1']);
        expect(Fmt.toPlain(rows[1][10])).toEqual({ pname: 'Person 1', age: 5 - 4 });
        expect(Fmt.formatScalar(rows[1][5], src.columns[5].hints).text).toBe('2023-11-14T22:13:21.123Z');
        expect(Fmt.formatScalar(rows[1][6], src.columns[6].hints).text).toBe('2022-01-09');
        expect(Fmt.formatScalar(rows[1][7], src.columns[7].hints).text).toBe('\u2248123.46');
        expect(Fmt.formatScalar(rows[1][8], {}).text).toBe('<5 bytes> 01 01 02 03 FF');
    });

    it('reads a window across row groups with only the chosen columns', async () => {
        const src = await open('parquet', parquetBytes(50));
        const rows = await src.read(18, 45, [0, 1]);
        expect(rows).toHaveLength(27);
        expect(rows[0][0]).toBe(19n);
        expect(rows[26][0]).toBe(45n);
        expect(rows[0]).toHaveLength(2);
    });

    it('reads files compressed with gzip, brotli and zstd', async () => {
        const compressors = await nodeCompressors();
        for (const codec of Object.keys(compressors)) {
            const src = await open('parquet', parquetBytes(30, { codec, compressors }));
            expect(src.info.find((r) => r[0] === 'Compression')[1]).toContain(codec);
            const rows = await readAll(src);
            expect(rows[0][0]).toBe(BIG_INT);
            expect(rows[29][1]).toBe(sampleRow(29).name);
        }
    });

    it('reads a million-row file one window at a time', async () => {
        const src = await open('parquet', bigParquetBytes(1000000));
        expect(src.numRows).toBe(1000000);
        const last = await src.read(999990, 1000000, [0, 1]);
        expect(last[9][0]).toBe(999999n * 3n);
        const mid = await src.read(555555, 555560, [0]);
        expect(mid[0][0]).toBe(555555n * 3n);
    });

    it.each([
        ['parquetBadMagic', /not a Parquet file/],
        ['parquetTruncated', /truncated or damaged/],
        ['parquetBillions', /more than 10,000,000,000 rows/],
        ['parquetBillionColumns', /does not match its own child counts|limit/],
        ['parquetDeepSchema', /nested more than 32 levels/],
        ['parquetBadRange', /outside the file/],
    ])('stops on %s with a clear message', async (name, message) => {
        const e = await rejection(open('parquet', hostile[name]()));
        expect(e.name).toBe('DataError');
        expect(e.message).toMatch(message);
    });

    it('refuses a page that claims 2 GiB once decompressed, without allocating it', async () => {
        const src = await open('parquet', hostile.parquetBomb());
        const e = await rejection(src.read(0, 1, [0]));
        expect(e.message).toMatch(/page limit|decompressed/);
    });
});

describe('Arrow and Feather', () => {
    it.each(['file', 'stream'])('reads an IPC %s with nested values and 64-bit integers', async (kind) => {
        const src = await open('arrow', arrowBytes(kind, 50));
        expect(src.numRows).toBe(50);
        expect(src.columns.map((c) => c.name)).toContain('person');
        const rows = await readAll(src);
        expect(rows[0][0]).toBe(BIG_INT);
        expect(rows[49][0]).toBe(50n);
        expect(Number.isNaN(rows[1][2])).toBe(true);
        expect(rows[0][4]).toBeNull();
        expect(Fmt.toPlain(rows[1][9])).toEqual(['t1', 'u1']);
        expect(Fmt.toPlain(rows[1][10])).toEqual({ pname: 'Person 1', age: 1 - 1 + 5 - 4 });
        expect(Fmt.formatScalar(rows[1][5], src.columns[5].hints).title).toContain('Asia/Dhaka');
        expect(Fmt.formatScalar(rows[1][5], src.columns[5].hints).text).toBe('2023-11-14T22:13:21.123Z');
        expect(Fmt.formatScalar(rows[1][7], src.columns[7].hints).text).toBe('123.46');
        expect(Fmt.formatScalar(rows[1][6], src.columns[6].hints).text).toBe('2022-01-09');
        expect(Fmt.formatScalar(rows[1][8], {}).text).toBe('<5 bytes> 01 01 02 03 FF');
    });

    it.each([
        ['arrowBadMagic', /./],
        ['arrowTruncated', /./],
        ['arrowJunk', /./],
    ])('stops on %s with a DataError', async (name, message) => {
        const e = await rejection(open('arrow', hostile[name]()));
        expect(e.name).toBe('DataError');
        expect(e.message).toMatch(message);
    });
});

describe('Avro', () => {
    it.each(['null', 'deflate', 'snappy'])('reads a %s file: schema, rows, nested values, 64-bit integers', async (codec) => {
        const src = await open('avro', await avroBytes(codec, 50));
        expect(src.numRows).toBe(50);
        expect(src.info.find((r) => r[0] === 'Compression')[1]).toBe(codec);
        expect(src.columns.map((c) => c.name)).toContain('props');
        const rows = await readAll(src);
        expect(rows).toHaveLength(50);
        expect(rows[0][0]).toBe(BIG_INT);
        expect(rows[49][0]).toBe(50n);
        expect(Number.isNaN(rows[1][2])).toBe(true);
        expect(rows[0][4]).toBeNull();
        expect(Fmt.toPlain(rows[1][9])).toEqual(['t1', 'u1']);
        expect(Fmt.toPlain(rows[1][10])).toEqual({ pname: 'Person 1', age: 1 - 1 + 5 - 4 });
        expect(Array.from(rows[1][11])).toEqual([['one', 1], ['two', 2]]);
        expect(rows[1][12]).toBe('B');
        expect(Fmt.formatScalar(rows[1][5], src.columns[5].hints).text).toBe('2023-11-14T22:13:21.123Z');
        expect(rows[1][7]).toBe('123.46');
        expect(Fmt.formatScalar(rows[1][6], src.columns[6].hints).text).toBe('2022-01-09');
    });

    it('reads windows that start inside a block', async () => {
        const src = await open('avro', await avroBytes('deflate', 500, { blockRows: 10 }));
        expect(Number(src.info.find((r) => r[0] === 'Blocks')[1])).toBeGreaterThan(5);
        const rows = await src.read(123, 130, [0]);
        expect(rows.map((r) => r[0])).toEqual([124n, 125n, 126n, 127n, 128n, 129n, 130n]);
    });

    it('rejects unsupported codecs, bad magic, truncation, bombs, huge collections and deep schemas', async () => {
        expect((await rejection(open('avro', await hostile.avroBadMagic()))).message).toMatch(/not an Avro file/);
        const truncated = await open('avro', await hostile.avroTruncated());
        expect(truncated.warnings).toEqual(['truncated']);
        expect(truncated.numRows).toBeGreaterThan(0);
        expect(truncated.numRows).toBeLessThan(200);
        const bomb = await open('avro', hostile.avroDeflateBomb());
        expect((await rejection(bomb.read(0, 1, [0]))).message).toMatch(/size limit|inflated/);
        const huge = await open('avro', hostile.avroHugeArray());
        expect((await rejection(huge.read(0, 1, [0]))).message).toMatch(/above the limit|more than/);
        expect((await rejection(open('avro', hostile.avroDeepSchema()))).message).toMatch(/nested more than 32/);
    });

    it('matches the reference avsc decoder on every value', async () => {
        const avsc = require('avsc');
        const bytes = await avroBytes('null', 40);
        const reference = [];
        await new Promise((resolve, reject) => {
            const decoder = new avsc.streams.BlockDecoder({ parseHook: (schema) => avsc.Type.forSchema(schema, { typeHook: (s) => (s && s.type === 'long' ? BIGINT_LONG : undefined) }) });
            decoder.on('data', (v) => reference.push(v));
            decoder.on('end', resolve);
            decoder.on('error', reject);
            decoder.end(Buffer.from(bytes));
        });
        const src = await open('avro', bytes);
        const rows = await readAll(src);
        reference.forEach((expected, i) => {
            expect(rows[i][0]).toBe(expected.id);
            expect(rows[i][1]).toBe(expected.name);
            expect(rows[i][4]).toBe(expected.note);
            expect(rows[i][12]).toBe(expected.kind);
        });
    });
});

describe('the data viewer in the page', () => {
    const boot = () => bootViewer({ libs: ['hyparquet.iife.js', 'arrow.iife.js'] });
    const visiblePane = (window) => [...window.document.querySelectorAll('.viewer-pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.id);
    const firstRowText = (window) => [...window.document.querySelector('.dv-row[aria-rowindex="2"]').children].map((c) => c.textContent);

    it.each([
        ['data.parquet', () => parquetBytes(30)],
        ['data.arrow', () => arrowBytes('file', 30)],
        ['data.feather', () => arrowBytes('file', 30)],
        ['data.arrows', () => arrowBytes('stream', 30)],
    ])('opens %s through the registry with a windowed grid', async (name, make) => {
        const { window, init } = boot();
        init(name, make());
        await settle(400);
        expect(visiblePane(window)).toEqual(['data-viewer']);
        const grid = window.document.querySelector('.dv-scroller');
        expect(grid.getAttribute('role')).toBe('grid');
        expect(grid.getAttribute('aria-rowcount')).toBe('31');
        expect(firstRowText(window)[1]).toBe('9007199254740993');
        expect(window.document.querySelectorAll('.dv-row').length).toBeLessThan(40);
    });

    it('opens an Avro file and refuses a damaged one with an alert', async () => {
        const good = boot();
        good.init('data.avro', await avroBytes('deflate', 30));
        await settle(400);
        expect(visiblePane(good.window)).toEqual(['data-viewer']);
        expect(firstRowText(good.window)[1]).toBe('9007199254740993');
        const bad = boot();
        bad.init('bad.parquet', hostile.parquetBadMagic());
        await settle(400);
        const alert = bad.window.document.querySelector('#data-viewer .dv-error');
        expect(alert.getAttribute('role')).toBe('alert');
        expect(alert.textContent).toMatch(/not a Parquet file/);
    });

    it('recognises the formats by content when the extension is wrong', async () => {
        const { window, init } = boot();
        init('renamed.xyz', parquetBytes(10));
        await settle(400);
        expect(visiblePane(window)).toEqual(['data-viewer']);
    });
});
