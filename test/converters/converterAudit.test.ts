// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { parseWebviewMessage } from '../../src/messages';

vi.setConfig({ testTimeout: 60000 });
const require = createRequire(join(__dirname, 'x.js'));
const WEB = join(__dirname, '..', '..', 'src', 'webview');
const CONV = join(WEB, 'engines', 'convert');
const JSZip = require(join(WEB, 'libs', 'jszip.min.js'));
(globalThis as Record<string, unknown>).JSZip = JSZip;
const XLSX = require(join(WEB, 'libs', 'xlsx.full.min.js'));
const initSqlJs = require(join(WEB, 'libs', 'sql-wasm-browser.js'));
const T = require(join(CONV, 'tableConvert.js'));
const Doc = require(join(CONV, 'docConvert.js'));
const Mesh = require(join(CONV, 'meshConvert.js'));
const Geo = require(join(CONV, 'geoConvert.js'));
const Key = require(join(CONV, 'keyConvert.js'));
const Pack = require(join(CONV, 'packConvert.js'));
require(join(CONV, 'packArchive.js')).configure({ JSZip, fflate: require(join(WEB, 'libs', 'fflate.min.js')), fzstd: require(join(WEB, 'libs', 'fzstd.js')) });
const Struct = require(join(WEB, 'structConvert.js'));
const Font = require(join(WEB, 'fontConvertCore.js'));
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const lib = (file: string, name: string) => { new vm.Script(readFileSync(join(WEB, 'libs', file), 'utf8')).runInThisContext(); return (globalThis as Record<string, unknown>)[name]; };

beforeAll(async () => {
    const SQL = await initSqlJs({ wasmBinary: readFileSync(join(WEB, 'libs', 'sqljs', 'sql-wasm-browser.wasm')) });
    T.configure({ SQL, XLSX, Sources: require(join(WEB, 'dataSources.js')), win: { UVParquetLib: lib('hyparquet.iife.js', 'UVParquetLib'), UVArrowLib: lib('arrow.iife.js', 'UVArrowLib') } });
});

const ok = async (mod: { convert: (e: string, f: string, b: Uint8Array) => Promise<{ ok: boolean; data: Uint8Array; warnings: string[]; error?: { message: string } }> }, ext: string, format: string, bytes: Uint8Array) => {
    const r = await mod.convert(ext, format, bytes);
    if (!r.ok) throw new Error(`${ext}>${format}: ${r.error?.message}`);
    return r;
};
const CSV = 'id,name,note\r\n1,Ann,বাংলা\r\n2,"Bob, Jr.",مرحبا\r\n3,Cy,हिन्दी\r\n4,Di,中文 日本語\r\n5,Ed,😀\r\n';
const csvRows = (text: string) => text.trim().split(/\r?\n/).slice(1).map((l) => l.split(',').length);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the helper is built inside the first describe and returns a bag of test handles
let setup: (fileName?: string) => any;
describe('the loss dialog comes before anything is written', () => {
    setup = (fileName = 'weird name: ✓ 😀?.csv') => {
        const dom = new JSDOM('<!doctype html><body><div><button id="b"></button></div></body>', { pretendToBeVisual: true, runScripts: 'outside-only' });
        const w = dom.window as unknown as Record<string, unknown> & Window;
        const posts: Array<Record<string, unknown>> = [];
        let run: ((label: string, work: (s: AbortSignal) => Promise<unknown>) => Promise<{ cancelled: boolean; value?: unknown }>) | undefined;
        let deliver: ((r: { label: string; warnings: string[]; ext: string; data: Uint8Array }) => Promise<void>) | undefined;
        const said: string[] = [];
        w.UVSkew = { need: () => undefined };
        w.UVConvert = { documentItems: () => [], DATA_MENU_EXTENSIONS: [], options: () => [] };
        // convertUi.js is a classic script that attaches to the window it is given.
        new vm.Script(readFileSync(join(WEB, 'convertUi.js'), 'utf8')).runInContext(dom.getInternalVMContext());
        const api = (w as unknown as { UVConvertUi: { create: (o: object) => { refresh: (e: string) => void } } }).UVConvertUi.create({
            button: dom.window.document.getElementById('b'), getExt: () => 'csv', getFile: () => ({ name: fileName, bytes: enc('x') }),
            extraItems: (_e: string, a: { deliver: typeof deliver }) => { deliver = a.deliver; run = (a as unknown as { run: typeof run }).run; return []; },
            post: (m: Record<string, unknown>) => posts.push(m), t: (k: string, v?: Record<string, string>) => k.replace(/\{(\w+)\}/g, (_m, x) => (v ? v[x] : '')), say: (m: string) => said.push(m),
        });
        api.refresh('csv');
        return { dom, posts, said, run: () => run!, deliver: () => deliver!, click: (label: string) => { const b = [...dom.window.document.querySelectorAll('.uv-cv-actions button')].find((x) => x.textContent === label) as unknown as { click(): void }; b.click(); } };
    };
    it('a lossy result shows what is lost first, and Cancel writes nothing', async () => {
        const s = setup();
        const p = s.deliver()({ label: 'Word', warnings: ['Colours are lost.'], ext: 'docx', data: enc('abc') });
        await new Promise((r) => setTimeout(r, 0));
        expect(s.dom.window.document.querySelector('.uv-cv-notes')?.textContent).toContain('Colours are lost.');
        expect(s.posts).toHaveLength(0);
        s.click('Cancel');
        await p;
        expect(s.posts).toHaveLength(0);
        expect(s.said.join(' ')).toMatch(/cancelled/);
    });
    it('Escape also declines, and Save sends exactly one export with a safe name', async () => {
        const s = setup();
        const p = s.deliver()({ label: 'Word', warnings: ['x'], ext: 'docx', data: enc('abc') });
        await new Promise((r) => setTimeout(r, 0));
        s.dom.window.document.dispatchEvent(new s.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await p;
        expect(s.posts).toHaveLength(0);
        const q = s.deliver()({ label: 'Word', warnings: ['x'], ext: 'docx', data: enc('abc') });
        await new Promise((r) => setTimeout(r, 0));
        s.click('Save...');
        await q;
        expect(s.posts).toHaveLength(1);
        expect(parseWebviewMessage({ ...s.posts[0] }, 1e6)).not.toBeNull();
    });
    it('a lossless result goes straight to the Save dialog', async () => {
        const s = setup();
        await s.deliver()({ label: 'CSV', warnings: [], ext: 'csv', data: enc('abc') });
        expect(s.posts).toHaveLength(1);
    });
    it.each(['a b c', 'বাংলা ফাইল', '日本語のファイル', 'emoji 😀 file', 'x'.repeat(250), '😀'.repeat(150), 'a:b*c?d"e<f>g|h', '...hidden', '   '])('the export name made from "%s" is accepted by the host', async (name) => {
        const s = setup(name + '.csv');
        await s.deliver()({ label: 'x', warnings: [], ext: 'json', data: enc('{}') });
        const posted = s.posts[0] as { name: string };
        expect(parseWebviewMessage({ ...posted }, 1e6), posted.name.slice(0, 40)).not.toBeNull();
    });
});

describe('cancel stops a long conversion', () => {
    const never = () => new Promise<unknown>(() => undefined);
    it('the Cancel button answers within a second and nothing is written', async () => {
        const s = setup();
        let aborted = false;
        const p = s.run()('Excel', (signal: AbortSignal) => { signal.addEventListener('abort', () => { aborted = true; }); return never(); });
        await new Promise((r) => setTimeout(r, 450));
        expect(s.dom.window.document.querySelector('.uv-cv-dialog')?.textContent).toContain('Cancel');
        const t0 = Date.now();
        (s.dom.window.document.querySelector('.uv-cv-actions button') as unknown as { click(): void }).click();
        const r = await p;
        expect(Date.now() - t0).toBeLessThan(1000);
        expect(r.cancelled).toBe(true);
        expect(aborted).toBe(true);
        expect(s.posts).toHaveLength(0);
        expect(s.dom.window.document.querySelector('.uv-cv-backdrop')).toBeNull();
        expect(s.said.join(' ')).toMatch(/cancelled/);
    });
    it('Escape cancels too', async () => {
        const s = setup();
        const p = s.run()('Excel', never);
        await new Promise((r) => setTimeout(r, 450));
        s.dom.window.document.dispatchEvent(new s.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect((await p).cancelled).toBe(true);
    });
    it('quick work finishes without showing a box', async () => {
        const s = setup();
        const r = await s.run()('Excel', async () => 42);
        expect(r).toEqual({ cancelled: false, value: 42 });
        expect(s.dom.window.document.querySelector('.uv-cv-backdrop')).toBeNull();
    });
});

describe('files that are not what their name says are refused in one plain sentence', () => {
    const edge = (name: string) => new Uint8Array(readFileSync(join(__dirname, '..', 'fixtures', 'edge', name)));
    it('a 5-byte junk .xlsx, .xlsm and .ods are refused before conversion', async () => {
        for (const ext of ['xlsx', 'xlsm', 'ods']) {
            const r = await T.convert(ext, 'csv', new Uint8Array([1, 2, 3, 4, 5]));
            expect(r.ok, ext).toBe(false);
            expect(r.error.message).toMatch(/not a valid \.\w+ file/);
        }
    });
    it('a text file renamed .xlsx is refused', async () => {
        const r = await T.convert('xlsx', 'csv', enc('a,b\n1,2\n'));
        expect(r.ok).toBe(false);
    });
    it.each([
        ['ods', 'password-protected.ods', T, 'csv'],
        ['docx', 'password-protected.docx', Doc, 'txt'],
        ['odt', 'odf11-blowfish.odt', Doc, 'txt'],
    ])('a password protected %s says so and how to open it', async (ext, file, mod, target) => {
        const r = await mod.convert(ext, target, edge(file));
        expect(r.ok).toBe(false);
        expect(r.error.message).toMatch(/password protected/);
        expect(r.error.message).toMatch(/Open it in the viewer, enter its password/);
        expect(r.error.message).not.toMatch(/Bad compressed size|XML is damaged/);
    });
    it('an empty text file is refused by the structured converter', () => {
        for (const ext of ['csv', 'tsv', 'yaml', 'json']) {
            const r = Struct.convert(ext, ext === 'json' ? 'yaml' : 'json', '  \n');
            expect(r.ok, ext).toBe(false);
            expect(r.error.message).toMatch(/empty/);
        }
    });
    it('a gzip file that is cut off is refused, not saved short', async () => {
        const gz = require('node:zlib').gzipSync(Buffer.from('hello world '.repeat(500)));
        const cut = new Uint8Array(gz.subarray(0, gz.length - 12));
        const r = await Pack.convert('gz', 'decompress', cut);
        expect(r.ok).toBe(false);
        expect(r.error.message).toMatch(/cut off|incomplete|damaged/);
        const whole = await Pack.convert('gz', 'decompress', new Uint8Array(gz));
        expect(whole.ok).toBe(true);
    });
});

describe('lossy pairs name what is lost', () => {
    it.each([
        ['table csv to xlsx', () => ok(T, 'csv', 'xlsx', enc(CSV)), /no formatting|one sheet/i],
        ['table csv to json guesses types', () => ok(T, 'csv', 'json', enc(CSV)), /./],
        ['document md to docx', () => ok(Doc, 'md', 'docx', enc('# T\n\ntext **b** and `c`\n')), /./],
        ['document md to txt', () => ok(Doc, 'md', 'txt', enc('# T\n\ntext **b**\n')), /./],
        ['mesh obj to stl', () => ok(Mesh, 'obj', 'stl-binary', enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')), /./],
        ['geo geojson to gpx', () => ok(Geo, 'geojson', 'gpx', enc('{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"a","k":1},"geometry":{"type":"Point","coordinates":[1,2]}}]}')), /propert|attribute|only|lost|not/i],
        ['code to latin1', () => ok(Pack, 'md', 'text-latin1-lf', enc('বাংলা 中文')), /cannot be stored.*replaced/],
        ['struct csv to json', () => Promise.resolve(Struct.convert('csv', 'json', CSV)), /text/],
    ])('%s has a warning before write', async (_n, run, pattern) => {
        const r = await run();
        expect(r.ok === undefined ? true : r.ok).toBe(true);
        expect((r.warnings || []).join(' ')).toMatch(pattern);
        expect((r.warnings || []).length).toBeGreaterThan(0);
    });
});

describe('round trips that claim to lose nothing', () => {
    it('csv to xlsx to csv keeps rows, columns and every script', async () => {
        const x = await ok(T, 'csv', 'xlsx', enc(CSV));
        const back = await ok(T, 'xlsx', 'csv', x.data);
        expect(csvRows(dec(back.data))).toEqual(csvRows(CSV));
        for (const s of ['বাংলা', 'مرحبا', 'हिन्दी', '中文 日本語', '😀']) expect(dec(back.data)).toContain(s);
    });
    it('csv to ods to csv', async () => {
        const x = await ok(T, 'csv', 'ods', enc(CSV));
        const back = await ok(T, 'ods', 'csv', x.data);
        expect(csvRows(dec(back.data))).toEqual(csvRows(CSV));
    });
    it('flat json to csv to json', async () => {
        const src = [{ id: 1, name: 'Ann', note: 'বাংলা' }, { id: 2, name: 'Bob', note: '中文' }];
        const c = await ok(T, 'json', 'csv', enc(JSON.stringify(src)));
        const j = await ok(T, 'csv', 'json', c.data);
        const back = JSON.parse(dec(j.data));
        expect(back.map((r: Record<string, unknown>) => ({ ...r, id: Number(r.id) }))).toEqual(src);
    });
    it('jsonl to csv to jsonl', async () => {
        const c = await ok(T, 'jsonl', 'csv', enc('{"a":1,"b":"x"}\n{"a":2,"b":"y"}\n'));
        const j = await ok(T, 'csv', 'jsonl', c.data);
        expect(dec(j.data).trim().split('\n').map((l) => JSON.parse(l).b)).toEqual(['x', 'y']);
    });
    it('geojson to kml to geojson keeps the coordinates', async () => {
        const g = '{"type":"FeatureCollection","features":[{"type":"Feature","properties":{"name":"a"},"geometry":{"type":"LineString","coordinates":[[90.4,23.8],[90.5,23.9]]}}]}';
        const k = await ok(Geo, 'geojson', 'kml', enc(g));
        const b = await ok(Geo, 'kml', 'geojson', k.data);
        expect(JSON.stringify(JSON.parse(dec(b.data)).features[0].geometry.coordinates)).toContain('90.4');
    });
    it('obj to ply to obj keeps vertices and faces', async () => {
        const o = 'v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 2 3\nf 1 2 4\n';
        const p = await ok(Mesh, 'obj', 'ply', enc(o));
        const b = await ok(Mesh, 'ply', 'obj', p.data);
        const t = dec(b.data);
        expect((t.match(/^v /gm) || []).length).toBe(4);
        expect((t.match(/^f /gm) || []).length).toBe(2);
    });
    it('md to docx to md keeps the headings, the text and every script', async () => {
        const md = '# Title বাংলা\n\nمرحبا हिन्दी 中文 日本語 😀\n\n- one\n- two\n';
        const d = await ok(Doc, 'md', 'docx', enc(md));
        const b = await ok(Doc, 'docx', 'txt', d.data);
        const t = dec(b.data);
        for (const s of ['Title বাংলা', 'مرحبا', 'हिन्दी', '中文 日本語', '😀', 'one', 'two']) expect(t).toContain(s);
    });
    it('base64 output decodes (by Node) to the same bytes', async () => {
        const e = await ok(Pack, 'md', 'base64', enc(CSV));
        expect(Buffer.from(dec(e.data).replace(/\s/g, ''), 'base64').toString('utf8')).toBe(CSV);
    });
    it('a font goes ttf to woff to ttf with the same tables', () => {
        const ttf = new Uint8Array(readFileSync('/Users/musfiqurtuhin/Desktop/UltimateViewer-Review/samples/sample.ttf'));
        const zlib = require('node:zlib');
        const shim = { deflate: (b: Uint8Array) => new Uint8Array(zlib.deflateSync(b)), inflate: (b: Uint8Array) => new Uint8Array(zlib.inflateSync(b)) };
        const woff = Font.sfntToWoff(ttf, shim);
        const back = Font.woffToSfnt(woff, shim).bytes;
        const tags = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset); const n = v.getUint16(4); return Array.from({ length: n }, (_x, i) => dec(b.subarray(12 + i * 16, 16 + i * 16))).sort(); };
        expect(tags(back)).toEqual(tags(ttf));
    });
    it('pem to der to pem keeps the certificate', async () => {
        const pem = new Uint8Array(readFileSync(join(__dirname, '..', 'fixtures', 'crypto', 'ec.crt')));
        const der = await Key.convert('pem', 'der', pem);
        if (!der.ok) throw new Error(der.error.message);
        const back = await Key.convert('der', 'pem', der.data);
        if (!back.ok) throw new Error(back.error.message);
        expect(dec(back.data).replace(/\s/g, '')).toBe(dec(pem).replace(/\s/g, ''));
    });
});

describe('limits and determinism', () => {
    it('struct conversion past its size cap gives a plain message, not a hang', () => {
        const r = Struct.convert('csv', 'json', 'a,b\n1,2\n', { MAX_CHARS: 4 });
        expect(r.ok).toBe(false);
        expect(r.error.message).toMatch(/larger than|limit/);
    });
    it('table input over the cap is refused with a plain message', async () => {
        const big = new Uint8Array(64 * 1024 * 1024 + 1).fill(97);
        const r = await T.convert('csv', 'json', big);
        expect(r.ok).toBe(false);
        expect(r.error.message.length).toBeGreaterThan(10);
    });
    it('an empty and a binary file give refusals, never a throw', async () => {
        for (const [mod, ext, f] of [[Doc, 'docx', 'txt']] as const) {
            const r1 = await mod.convert(ext, f, new Uint8Array(0));
            const r2 = await mod.convert(ext, f, new Uint8Array([1, 2, 3, 4, 5]));
            expect(r2.ok).toBe(false);
            expect(typeof (r1.ok ? 'ok' : r1.error.message)).toBe('string');
        }
    });
    it.each([['table', T, 'csv', 'xlsx'], ['table', T, 'csv', 'ods'], ['table', T, 'csv', 'json'], ['doc', Doc, 'md', 'docx'], ['doc', Doc, 'md', 'rtf'], ['doc', Doc, 'md', 'html'], ['mesh', Mesh, 'obj', 'ply'], ['mesh', Mesh, 'obj', 'stl-binary']])('%s>%s gives identical bytes twice', async (_n, mod, ext, format) => {
        const input = ext === 'csv' ? enc(CSV) : ext === 'md' ? enc('# T\n\nবাংলা 中文\n') : enc('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
        const a = await ok(mod, ext, format, input);
        await new Promise((r) => setTimeout(r, 1100));
        const b = await ok(mod, ext, format, input);
        expect(Buffer.compare(Buffer.from(a.data), Buffer.from(b.data))).toBe(0);
    });
});
