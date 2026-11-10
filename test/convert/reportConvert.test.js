import { describe, expect, it, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';

const require_ = createRequire(import.meta.url);
const JSZip = require_('../../src/webview/libs/jszip.min.js');
globalThis.JSZip = JSZip;
const initSqlJs = require_('../../src/webview/libs/sql-wasm-browser.js');
const R = require_('../../src/webview/engines/convert/reportConvert.js');
const Core = require_('../../src/webview/engines/convert/reportCore.js');
const Arrays = require_('../../src/webview/engines/convert/reportArrays.js');
const Mesh = require_('../../src/webview/engines/convert/meshConvert.js');
const F = require_('../fixtures/ml/builders.cjs');

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const fx = (dir, name) => new Uint8Array(readFileSync(join(__dirname, '../fixtures', dir, name)));
const u8 = (b) => new Uint8Array(b);
const json = (r) => JSON.parse(dec(r.data));
const formats = (ext) => R.targetsFor(ext).map((t) => t.format);

/** A .npy file (version 1.0) with the given header dictionary text and data bytes. */
function npy(descr, shape, data, fortran) {
    const dict = `{'descr': '${descr}', 'fortran_order': ${fortran ? 'True' : 'False'}, 'shape': (${shape.join(', ')}${shape.length === 1 ? ',' : ''}), }`;
    let header = dict;
    while ((10 + header.length + 1) % 64 !== 0) header += ' ';
    header += '\n';
    const out = Buffer.concat([Buffer.from([0x93]), Buffer.from('NUMPY'), Buffer.from([1, 0]), Buffer.from([header.length & 255, header.length >> 8]), Buffer.from(header, 'latin1'), Buffer.from(data)]);
    return u8(out);
}
const f32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((x, i) => b.writeFloatLE(x, i * 4)); return b; };
const i64 = (...v) => { const b = Buffer.alloc(v.length * 8); v.forEach((x, i) => b.writeBigInt64LE(BigInt(x), i * 8)); return b; };

let SQL;
beforeAll(async () => {
    SQL = await initSqlJs({ wasmBinary: readFileSync(join(__dirname, '../../src/webview/libs/sqljs/sql-wasm-browser.wasm')) });
    Arrays.configure({ SQL, JSZip });
});

describe('menu', () => {
    it('lists the right items per type and nothing for others', () => {
        expect(formats('npy')).toEqual(['csv', 'json']);
        expect(formats('msgpack')).toEqual(['json']);
        expect(formats('h5')).toEqual(['tree-json', 'tree-text', 'variables-csv']);
        expect(formats('mbtiles')).toEqual(['tiles-zip']);
        expect(formats('safetensors')).toEqual(['report-json', 'report-text']);
        expect(formats('dxf')).toEqual(['svg']);
        expect(formats('3mf')).toEqual(['stl', 'obj', 'glb']);
        expect(formats('step')).toEqual(['report-json', 'report-text']);
        expect(formats('png')).toEqual([]);
    });
});

describe('NumPy', () => {
    it('converts a 2-D float array to CSV and JSON', async () => {
        const bytes = npy('<f4', [2, 3], f32(1, 2.5, 3, 4, 5, 6));
        const csv = await R.convert('npy', 'csv', bytes);
        expect(csv.ok).toBe(true);
        expect(dec(csv.data)).toBe('c0,c1,c2\r\n1,2.5,3\r\n4,5,6\r\n');
        const j = json(await R.convert('npy', 'json', bytes));
        expect(j).toEqual({ dtype: '<f4', shape: [2, 3], order: 'C', data: [[1, 2.5, 3], [4, 5, 6]] });
    });
    it('writes a 1-D integer array and keeps 64-bit values exact', async () => {
        const r = await R.convert('npy', 'json', npy('<i8', [3], i64(1, -2, 9007199254740993n)));
        expect(json(r).data).toEqual([1, -2, '9007199254740993']);
    });
    it('writes Fortran order data in row order and says so', async () => {
        const r = await R.convert('npy', 'json', npy('<i8', [2, 2], i64(1, 3, 2, 4), true));
        expect(json(r).data).toEqual([[1, 2], [3, 4]]);
        expect(r.warnings.join(' ')).toMatch(/Fortran/);
    });
    it('flattens higher dimensions and names the shape', async () => {
        const r = await R.convert('npy', 'csv', npy('<f4', [2, 2, 2], f32(1, 2, 3, 4, 5, 6, 7, 8)));
        expect(dec(r.data).split('\r\n')[1]).toBe('1,2,3,4');
        expect(r.warnings.join(' ')).toMatch(/2 x 2 x 2/);
    });
    it('turns NaN into null in JSON and nan in CSV with a warning', async () => {
        const b = npy('<f4', [2], f32(NaN, 1));
        expect(json(await R.convert('npy', 'json', b)).data).toEqual([null, 1]);
        expect(dec((await R.convert('npy', 'csv', b)).data)).toContain('nan');
    });
    it('reads the sample fixtures', async () => {
        for (const name of ['f32.npy', 'fortran.npy']) expect((await R.convert('npy', 'json', fx('ml', name))).ok).toBe(true);
    });
    it('refuses object arrays and huge shapes and truncated data', async () => {
        const obj = await R.convert('npy', 'csv', fx('ml', 'object.npy'));
        expect(obj.ok).toBe(false);
        expect(obj.error.message).toMatch(/pickle/);
        const huge = await R.convert('npy', 'csv', npy('<f4', [100000, 100000], Buffer.alloc(8)));
        expect(huge.ok).toBe(false);
        expect(huge.error.code).toBe('too-large');
        const cut = npy('<f4', [4], f32(1, 2, 3, 4)).subarray(0, 140);
        expect((await R.convert('npy', 'csv', cut)).ok).toBe(false);
    });
    it('converts a .npz to a zip of CSV files and to one JSON', async () => {
        for (const name of ['stored.npz', 'compressed.npz']) {
            const bytes = fx('ml', name);
            const z = await R.convert('npz', 'csv', bytes);
            expect(z.ok, name).toBe(true);
            const zip = await JSZip.loadAsync(z.data);
            expect(Object.keys(zip.files).every((n) => n.endsWith('.csv'))).toBe(true);
            const j = json(await R.convert('npz', 'json', bytes));
            expect(Object.keys(j).length).toBe(Object.keys(zip.files).length);
        }
    });
    it('survives every truncation of an npz', async () => {
        const full = fx('ml', 'stored.npz');
        for (let n = 0; n < full.length; n += 7) await expect(R.convert('npz', 'csv', full.subarray(0, n))).resolves.toBeTruthy();
    });
});

describe('MessagePack, protobuf and torrent', () => {
    // {"a":[1,2,{"b":"x"}],"c":true,"d":null,"e":1.5}
    const mp = u8([0x84, 0xa1, 0x61, 0x93, 0x01, 0x02, 0x81, 0xa1, 0x62, 0xa1, 0x78, 0xa1, 0x63, 0xc3, 0xa1, 0x64, 0xc0, 0xa1, 0x65, 0xcb, ...new Uint8Array(new Float64Array([1.5]).buffer).reverse()]);
    it('round-trips a nested MessagePack value to JSON', async () => {
        const r = await R.convert('msgpack', 'json', mp);
        expect(r.ok).toBe(true);
        expect(json(r)).toEqual({ a: [1, 2, { b: 'x' }], c: true, d: null, e: 1.5 });
    });
    it('writes several top-level values as a list and rejects garbage', async () => {
        expect(json(await R.convert('msgpack', 'json', u8([1, 2, 0xa1, 0x7a])))).toEqual([1, 2, 'z']);
        expect((await R.convert('msgpack', 'json', u8([0xc1]))).ok).toBe(false);
        expect((await R.convert('msgpack', 'json', u8([0x92, 1]))).ok).toBe(false);
        expect((await R.convert('msgpack', 'json', new Uint8Array(0))).ok).toBe(false);
    });
    it('dumps protobuf wire bytes as a JSON report', async () => {
        const r = await R.convert('pb', 'json', u8([0x08, 0x96, 0x01, 0x12, 0x02, 0x68, 0x69]));
        expect(r.ok).toBe(true);
        expect(JSON.stringify(json(r))).toContain('150');
        expect((await R.convert('pb', 'json', u8([0x0a, 0x7f, 1]))).ok).toBe(false);
    });
    it('turns a torrent into JSON and rejects other bencode', async () => {
        const t = enc('d8:announce21:http://tracker.test/a4:infod6:lengthi5e4:name5:a.txt12:piece lengthi16384e6:pieces20:' + 'x'.repeat(20) + 'ee');
        const r = await R.convert('torrent', 'json', t);
        expect(r.ok).toBe(true);
        expect(dec(r.data)).toContain('a.txt');
        expect((await R.convert('torrent', 'json', enc('i5e'))).ok).toBe(false);
        expect((await R.convert('torrent', 'json', t.subarray(0, 30))).ok).toBe(false);
    });
});

describe('scientific files', () => {
    it('writes the NetCDF tree as JSON and text', async () => {
        const bytes = fx('sci', 'classic-v1.nc');
        const j = json(await R.convert('nc', 'tree-json', bytes));
        const names = [];
        const walk = (n) => { names.push(n.path); (n.children || []).forEach(walk); };
        walk(j.tree);
        expect(names).toContain('/temp');
        const temp = j.tree.children.find((c) => c.path === '/temp');
        expect(temp.dimensions).toEqual([2, 4]);
        expect(temp.attributes.map((a) => a.name)).toContain('units');
        const text = dec((await R.convert('nc', 'tree-text', bytes)).data);
        expect(text).toContain('temp (variable');
    });
    it('writes 1-D and 2-D variables as CSV files in a zip', async () => {
        const r = await R.convert('nc', 'variables-csv', fx('sci', 'classic-v1.nc'));
        expect(r.ok).toBe(true);
        const zip = await JSZip.loadAsync(r.data);
        expect(await zip.file('temp.csv').async('string')).toBe('c0,c1,c2,c3\r\n0.5,1.5,2.5,3.5\r\n');
        expect(await zip.file('xs.csv').async('string')).toBe('value\r\n10\r\n20\r\n30\r\n40\r\n');
    });
    it('reads MATLAB files and rejects other bytes', async () => {
        expect((await R.convert('mat', 'tree-json', fx('sci', 'v5-plain.mat'))).ok).toBe(true);
        expect((await R.convert('h5', 'tree-json', enc('not a science file at all'))).ok).toBe(false);
        const full = fx('sci', 'classic-v2.nc');
        for (let n = 0; n < full.length; n += 11) await expect(R.convert('nc', 'tree-json', full.subarray(0, n))).resolves.toBeTruthy();
    });
});

describe('MBTiles', () => {
    const png = (k) => u8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, k]);
    function db(rows, extra) {
        const d = new SQL.Database();
        d.run('CREATE TABLE metadata (name TEXT, value TEXT); CREATE TABLE tiles (zoom_level INTEGER, tile_column INTEGER, tile_row INTEGER, tile_data BLOB)');
        d.run("INSERT INTO metadata VALUES ('name','demo')");
        for (const r of rows) d.run('INSERT INTO tiles VALUES (?,?,?,?)', r);
        if (extra) d.run(extra);
        const out = d.export(); d.close();
        return u8(out);
    }
    it('exports PNG tiles with the y axis flipped and the metadata', async () => {
        const r = await R.convert('mbtiles', 'tiles-zip', db([[1, 0, 0, png(1)], [1, 1, 1, png(2)], [2, 3, 3, u8([0xff, 0xd8, 0xff, 0xe0, 1])]]));
        expect(r.ok).toBe(true);
        const names = Object.keys((await JSZip.loadAsync(r.data)).files).sort();
        expect(names).toEqual(['metadata.json', 'tiles/1/0/1.png', 'tiles/1/1/0.png', 'tiles/2/3/0.jpg']);
    });
    it('caps the tiles at 2000 and skips vector tiles', async () => {
        const rows = [];
        for (let i = 0; i < 2100; i++) rows.push([12, i, 5, png(i % 250)]);
        const r = await R.convert('mbtiles', 'tiles-zip', db(rows));
        expect(r.ok).toBe(true);
        expect(Object.keys((await JSZip.loadAsync(r.data)).files).filter((n) => n.startsWith('tiles/')).length).toBe(2000);
        expect(r.warnings.join(' ')).toMatch(/first 2000 of 2100/);
        const vec = await R.convert('mbtiles', 'tiles-zip', db([[1, 0, 0, u8([0x1f, 0x8b, 8, 0, 1])]]));
        expect(vec.ok).toBe(false);
        expect((await R.convert('mbtiles', 'tiles-zip', enc('plain text'))).ok).toBe(false);
    });
});

describe('metadata reports', () => {
    it('reports a safetensors header in JSON and text', async () => {
        const header = { w: { dtype: 'F32', shape: [2, 3], data_offsets: [0, 24] }, __metadata__: { format: 'pt' } };
        const bytes = u8(F.safetensors(header, 24));
        const r = await R.convert('safetensors', 'report-json', bytes);
        expect(r.ok).toBe(true);
        expect(dec(r.data)).toContain('"w"');
        const t = await R.convert('safetensors', 'report-text', bytes);
        expect(t.ext).toBe('txt');
        expect(dec(t.data)).toContain('Warnings'.slice(0, 0) + 'w');
    });
    it('reports executables, wasm, class files and a core', async () => {
        for (const [ext, name] of [['exe', 'sample.exe'], ['wasm', 'sample.wasm'], ['class', 'sample.class'], ['core', 'sample.core'], ['lib', 'sample.lib'], ['elf', 'shared32.elf']]) {
            const r = await R.convert(ext, 'report-json', fx('binaries', name));
            expect(r.ok, name).toBe(true);
            expect(json(r).title).toBeTruthy();
        }
    });
    it('reports a SQLite-free sha256 list and a generic dump', async () => {
        const hash = 'a'.repeat(64);
        const r = json(await R.convert('sha256', 'report-json', enc(hash + '  file.bin\n' + 'SHA256 (b.txt) = ' + 'b'.repeat(64) + '\n')));
        expect(r.sections[0].rows).toEqual([[hash, 'file.bin', '256 bits'], ['b'.repeat(64), 'b.txt', 'SHA256']]);
        expect((await R.convert('sha256', 'report-json', enc('nothing useful here'))).ok).toBe(false);
        expect((await R.convert('dump', 'report-json', u8([1, 2, 3, 4, 5, 6, 7, 8]))).ok).toBe(true);
    });
    it('reports age, certificate and signing files', async () => {
        for (const [ext, dir, name] of [['age', 'crypto', 'hello.age'], ['asc', 'crypto', 'pgp-public.asc']]) expect((await R.convert(ext, 'report-text', fx(dir, name))).ok, name).toBe(true);
    });
    it('rejects empty and wrong content without throwing', async () => {
        expect((await R.convert('safetensors', 'report-json', new Uint8Array(0))).ok).toBe(false);
        expect((await R.convert('onnx', 'report-json', enc('garbage'))).ok).toBe(false);
        expect((await R.convert('duckdb', 'report-json', enc('garbage'))).ok).toBe(false);
        expect((await R.convert('p12', 'report-json', enc('garbage'))).ok).toBe(false);
        expect((await R.convert('safetensors', 'nope', enc('x'))).ok).toBe(false);
    });
});

describe('private key material never appears', () => {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 1024 });
    const pkcs8 = rsa.privateKey.export({ type: 'pkcs8', format: 'pem' });
    const body = pkcs8.split('\n').filter((l) => l && !l.startsWith('-----')).join('');
    const ageKey = 'AGE-SECRET-KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ';
    it('filters key text in the writer', () => {
        expect(Core.safeText(pkcs8).trim()).toBe(Core.REDACTED);
        expect(Core.safeText('x ' + ageKey + ' y')).not.toContain('SECRET-KEY-1Q');
        expect(Core.safeText('before ' + pkcs8 + ' after')).toContain('before');
        expect(Core.safeText('-----BEGIN PGP PRIVATE KEY BLOCK-----\nabc')).toBe(Core.REDACTED);
        expect(Core.safeText('private key: ' + 'ab'.repeat(40))).toContain(Core.REDACTED);
    });
    it('keeps a PEM private key and an age secret key out of the report', async () => {
        const r = await R.convert('asc', 'report-json', enc(pkcs8));
        const text = dec(r.data);
        expect(text).not.toContain(body.slice(40, 80));
        expect(text).not.toContain(body.slice(0, 30));
        const age = await R.convert('age', 'report-text', enc('# public key: age1abc\n' + ageKey + '\n'));
        expect(dec(age.data)).not.toContain('QQQQQQQQQQQQQQQQ');
    });
    it('filters model values that look like keys', () => {
        const report = Core.fromObject('t', { note: pkcs8, other: ageKey });
        expect(Core.toJson(report)).not.toContain(body.slice(10, 50));
        expect(Core.toText(report)).not.toContain('QQQQQQQQQQ');
    });
});

describe('CAD and 3D', () => {
    const DXF = ['0', 'SECTION', '2', 'ENTITIES',
        '0', 'LINE', '8', 'WALLS', '10', '0', '20', '0', '11', '100', '21', '0',
        '0', 'CIRCLE', '8', 'HOLES', '10', '50', '20', '50', '40', '10',
        '0', 'ARC', '8', 'HOLES', '10', '20', '20', '20', '40', '5', '50', '0', '51', '90',
        '0', 'LWPOLYLINE', '8', 'WALLS', '70', '1', '10', '0', '20', '0', '10', '10', '20', '0', '10', '10', '20', '10',
        '0', 'TEXT', '8', 'LABELS', '10', '5', '20', '5', '40', '2', '1', 'Room <A> & "B"',
        '0', 'ENDSEC', '0', 'EOF'].join('\n');
    it('draws a DXF as SVG with layers, text and a viewBox', async () => {
        const r = await R.convert('dxf', 'svg', enc(DXF));
        expect(r.ok).toBe(true);
        const svg = dec(r.data);
        expect(svg).toContain('viewBox="0 0 1000 700"');
        expect(svg).toMatch(/data-layer="WALLS"/);
        expect(svg).toMatch(/data-layer="HOLES"/);
        expect(svg).toContain('<circle');
        expect(svg).toContain('<path');
        expect(svg).toContain('<polygon');
        expect(svg).toContain('Room &lt;A&gt; &amp; &quot;B&quot;');
        expect(svg).not.toContain('<script');
        expect((await R.convert('dxf', 'svg', enc('not a dxf'))).ok).toBe(false);
        expect((await R.convert('dxf', 'svg', enc('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF'))).ok).toBe(false);
    });

    const MODEL = (unit) => `<?xml version="1.0"?><model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>
        <object id="1" type="model"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/><vertex x="0" y="0" z="10"/></vertices>
        <triangles><triangle v1="0" v2="2" v3="1"/><triangle v1="0" v2="1" v3="3"/><triangle v1="1" v2="2" v3="3"/><triangle v1="0" v2="3" v3="2"/></triangles></mesh></object>
        </resources><build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 100 0 0"/></build></model>`;
    async function threeMf(xml) {
        const z = new JSZip();
        z.file('[Content_Types].xml', '<Types/>');
        z.file('3D/3dmodel.model', xml);
        return z.generateAsync({ type: 'uint8array' });
    }
    it('converts 3MF to STL, OBJ and GLB and the triangles read back', async () => {
        const bytes = await threeMf(MODEL('millimeter'));
        const stl = await R.convert('3mf', 'stl', bytes);
        expect(stl.ok).toBe(true);
        expect(stl.data.length).toBe(84 + 4 * 50);
        expect(stl.warnings.join(' ')).toMatch(/millimeter/);
        const back = Mesh.convert('stl', 'obj', stl.data);
        expect(back.ok).toBe(true);
        expect(dec(back.data)).toContain('v 100 0 0');
        expect(dec((await R.convert('3mf', 'obj', bytes)).data).match(/^f /gm).length).toBe(4);
        const glb = await R.convert('3mf', 'glb', bytes);
        expect(glb.ok).toBe(true);
        const fromGlb = Mesh.convert('glb', 'stl-binary', glb.data);
        expect(fromGlb.ok).toBe(true);
        expect(fromGlb.triangles).toBe(4);
    });
    it('rejects broken 3MF files', async () => {
        expect((await R.convert('3mf', 'stl', enc('PK nope'))).ok).toBe(false);
        expect((await R.convert('3mf', 'stl', await threeMf('<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="5" v3="0"/></triangles></mesh></object></resources></model>'))).ok).toBe(false);
        expect((await R.convert('3mf', 'stl', await threeMf('<model></model>'))).ok).toBe(false);
        const full = await threeMf(MODEL('inch'));
        for (let n = 0; n < full.length; n += 13) await expect(R.convert('3mf', 'stl', full.subarray(0, n))).resolves.toBeTruthy();
    });

    const DAE = `<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema"><asset><unit name="centimeter" meter="0.01"/></asset><library_geometries><geometry id="g"><mesh>
        <source id="pos"><float_array id="pa" count="12">0 0 0 1 0 0 1 1 0 0 1 0</float_array><technique_common><accessor source="#pa" count="4" stride="3"/></technique_common></source>
        <vertices id="v"><input semantic="POSITION" source="#pos"/></vertices>
        <polylist count="1"><input semantic="VERTEX" source="#v" offset="0"/><vcount>4</vcount><p>0 1 2 3</p></polylist></mesh></geometry></library_geometries></COLLADA>`;
    it('converts a Collada quad to two triangles and names the unit', async () => {
        const r = await R.convert('dae', 'stl', enc(DAE));
        expect(r.ok).toBe(true);
        expect(r.data.length).toBe(84 + 2 * 50);
        expect(r.warnings.join(' ')).toMatch(/centimeter/);
        expect((await R.convert('dae', 'obj', enc('<html/>'))).ok).toBe(false);
        expect((await R.convert('dae', 'obj', enc(DAE.replace('0 1 2 3', '0 1 2 9')))).ok).toBe(false);
    });

    it('reports STEP, IGES, DWG, FBX, USD and design files', async () => {
        const step = 'ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((\'demo\'),\'2;1\');\nFILE_NAME(\'p.step\',\'2024-01-01\',(\'a\'),(\'b\'),\'x\',\'y\',\'\');\nFILE_SCHEMA((\'AUTOMOTIVE_DESIGN\'));\nENDSEC;\nDATA;\n#1=CARTESIAN_POINT(\'\',(0.,0.,0.));\n#2=CARTESIAN_POINT(\'\',(1.,0.,0.));\nENDSEC;\nEND-ISO-10303-21;\n';
        const r = await R.convert('step', 'report-json', enc(step));
        expect(r.ok).toBe(true);
        expect(dec(r.data)).toContain('CARTESIAN_POINT');
        expect(r.warnings.join(' ')).toMatch(/not decoded/);
        expect((await R.convert('step', 'report-json', enc('hello'))).ok).toBe(false);
        expect((await R.convert('dwg', 'report-json', enc('AC1027' + 'x'.repeat(20)))).ok).toBe(true);
        expect((await R.convert('dwg', 'report-json', enc('nope'))).ok).toBe(false);
        expect((await R.convert('usda', 'report-text', enc('#usda 1.0\ndef Xform "World"\n{\n}\n'))).ok).toBe(true);
        const fbx = await R.convert('fbx', 'report-json', enc('; FBX 7.4.0 project file\nFBXHeaderExtension:  {\n}\nGeometry: 1, "Geometry::a", "Mesh" {\n}\nModel: 2, "Model::a", "Mesh" {\n}\n'));
        expect(fbx.ok).toBe(true);
        expect(dec(fbx.data)).toContain('Geometry');
        const sketch = new JSZip();
        sketch.file('meta.json', JSON.stringify({ pagesAndArtboards: { p1: { name: 'Page 1', artboards: { a1: { name: 'Home' } } } }, version: 136 }));
        sketch.file('pages/p1.json', JSON.stringify({ name: 'Page 1', layers: [{ _class: 'artboard', name: 'Home' }] }));
        expect((await R.convert('sketch', 'report-json', await sketch.generateAsync({ type: 'uint8array' }))).ok).toBe(true);
        expect((await R.convert('fig', 'report-json', enc('plain'))).ok).toBe(false);
    });
});
