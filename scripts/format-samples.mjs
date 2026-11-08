// Builders for the TIFF, PSD, ICNS, font and draw.io sample files, used by scripts/make-samples.mjs and by the
// browser tests. Everything is written by hand (or with opentype.js and zlib), so no sample is copied from a
// third party. Hostile variants are here too: oversized headers, truncated tables and expansion bombs.
import { createRequire } from 'node:module';
import { deflateSync, deflateRawSync, createDeflateRaw } from 'node:zlib';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Buffer } from 'node:buffer';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

// ------------------------------------------------------------------ pixels
/** A colourful test pattern with `spp` samples per pixel at 8 or 16 bits. */
function pattern(width, height, spp, bps) {
    const bytes = bps / 8;
    const data = Buffer.alloc(width * height * spp * bytes);
    let at = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            for (let s = 0; s < spp; s++) {
                const v = s === 0 ? x / width : s === 1 ? y / height : s === 2 ? ((x + y) % 32) / 32 : 1;
                const n = Math.round(v * (bps === 16 ? 65535 : 255));
                if (bps === 16) data.writeUInt16LE(n, at); else data[at] = n;
                at += bytes;
            }
        }
    }
    return data;
}

function packBits(data, rowBytes) {
    const out = [];
    for (let row = 0; row < data.length; row += rowBytes) {
        for (let i = row; i < row + rowBytes; i += 128) {
            const n = Math.min(128, row + rowBytes - i);
            out.push(n - 1, ...data.subarray(i, i + n));
        }
    }
    return Buffer.from(out);
}

// ------------------------------------------------------------------ TIFF
/**
 * Writes a little-endian TIFF. Each page: { width, height, spp, bps, photometric, compression?, data?, colorMap?, rawStrip? }.
 * `data` defaults to a test pattern; PackBits (32773) is applied here, other compressions need `rawStrip`.
 */
export function makeTiff(pages) {
    const parts = [Buffer.from([0x49, 0x49, 0x2a, 0, 0, 0, 0, 0])];
    let size = 8;
    const push = (b) => { if (size % 2) { parts.push(Buffer.alloc(1)); size += 1; } const at = size; parts.push(b); size += b.length; return at; };
    let previousNext = 4;
    const patches = [];
    for (const p of pages) {
        const compression = p.compression || 1;
        const raw = p.data || pattern(p.width, p.height, p.spp, p.bps);
        const strip = p.rawStrip || (compression === 32773 ? packBits(raw, p.width * p.spp * (p.bps / 8)) : raw);
        const stripAt = push(strip);
        const bps = Buffer.alloc(p.spp * 2);
        for (let i = 0; i < p.spp; i++) bps.writeUInt16LE(p.bps, i * 2);
        const bpsAt = p.spp > 2 ? push(bps) : 0;
        const mapAt = p.colorMap ? push(p.colorMap) : 0;
        const resAt = push(Buffer.from([72, 0, 0, 0, 1, 0, 0, 0]));
        const software = Buffer.from('Ultimate Viewer samples\0');
        const softAt = push(software);
        const entries = [
            [256, 4, 1, p.width], [257, 4, 1, p.height],
            [258, 3, p.spp, p.spp > 2 ? bpsAt : p.bps], [259, 3, 1, compression], [262, 3, 1, p.photometric],
            [270, 2, 12, 0], [273, 4, 1, stripAt], [277, 3, 1, p.spp], [278, 4, 1, p.height], [279, 4, 1, strip.length],
            [282, 5, 1, resAt], [283, 5, 1, resAt], [296, 3, 1, 2], [305, 2, software.length, softAt],
        ];
        if (p.colorMap) entries.push([320, 3, p.colorMap.length / 2, mapAt]);
        const descAt = push(Buffer.from('Test page\0\0\0'));
        entries.find((e) => e[0] === 270)[3] = descAt;
        entries.sort((a, b) => a[0] - b[0]);
        const ifd = Buffer.alloc(2 + entries.length * 12 + 4);
        ifd.writeUInt16LE(entries.length, 0);
        entries.forEach(([tag, type, count, value], i) => {
            const o = 2 + i * 12;
            ifd.writeUInt16LE(tag, o); ifd.writeUInt16LE(type, o + 2); ifd.writeUInt32LE(count, o + 4);
            if (type === 3 && count === 1) ifd.writeUInt16LE(value, o + 8); else if (type === 3 && count === 2) ifd.writeUInt16LE(value, o + 8); else ifd.writeUInt32LE(value, o + 8);
            if (type === 3 && count === 2 && tag === 258) { ifd.writeUInt16LE(p.bps, o + 8); ifd.writeUInt16LE(p.bps, o + 10); }
        });
        const ifdAt = push(ifd);
        patches.push([previousNext, ifdAt]);
        previousNext = ifdAt + 2 + entries.length * 12;
    }
    const out = Buffer.concat(parts);
    for (const [at, value] of patches) out.writeUInt32LE(value, at);
    return out;
}

export const tiffSingle = () => makeTiff([{ width: 64, height: 48, spp: 3, bps: 8, photometric: 2 }]);
export const tiffMulti = () => makeTiff([
    { width: 64, height: 48, spp: 3, bps: 8, photometric: 2 },
    { width: 40, height: 40, spp: 1, bps: 16, photometric: 1 },
    { width: 32, height: 32, spp: 3, bps: 8, photometric: 2, compression: 32773 },
    { width: 32, height: 24, spp: 4, bps: 8, photometric: 5 },
    (() => {
        const map = Buffer.alloc(768 * 2);
        for (let i = 0; i < 256; i++) { map.writeUInt16LE(i * 257, i * 2); map.writeUInt16LE((255 - i) * 257, 512 + i * 2); map.writeUInt16LE(((i * 7) % 256) * 257, 1024 + i * 2); }
        return { width: 32, height: 32, spp: 1, bps: 8, photometric: 3, colorMap: map, data: Buffer.from(Array.from({ length: 1024 }, (_, i) => (i % 32) * 8)) };
    })(),
    { width: 16, height: 16, spp: 1, bps: 8, photometric: 1, compression: 34712, rawStrip: Buffer.alloc(32) },
]);
/** A TIFF whose header claims a page of 100000 x 100000 pixels with a few bytes of data. */
export const tiffHuge = () => makeTiff([{ width: 100000, height: 100000, spp: 1, bps: 8, photometric: 1, data: Buffer.alloc(16), rawStrip: Buffer.alloc(16) }]);
/** A TIFF whose directory chain points back at itself. */
export function tiffLoop() {
    const t = tiffSingle();
    const ifdAt = t.readUInt32LE(4);
    const count = t.readUInt16LE(ifdAt);
    t.writeUInt32LE(ifdAt, ifdAt + 2 + count * 12);
    return t;
}

// ------------------------------------------------------------------ PSD
const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const be16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };

/** A small 8-bit RGB Photoshop file with a merged image and three layers (one hidden, one in a group). */
export function makePsd({ width = 64, height = 48, version = 1 } = {}) {
    const header = Buffer.concat([Buffer.from('8BPS'), be16(version), Buffer.alloc(6), be16(3), be32(height), be32(width), be16(8), be16(3)]);
    const pascal = (name) => { const raw = Buffer.concat([Buffer.from([name.length]), Buffer.from(name, 'latin1')]); return Buffer.concat([raw, Buffer.alloc((4 - (raw.length % 4)) % 4)]); };
    const tag = (key, data) => Buffer.concat([Buffer.from('8BIM'), Buffer.from(key), be32(data.length), data]);
    const layer = (name, rect, opts) => {
        const w = rect[2] - rect[0];
        const h = rect[3] - rect[1];
        const planes = [0, 1, 2].map((c) => Buffer.concat([be16(0), Buffer.alloc(w * h, c === opts.channel ? 255 : 40)]));
        const extra = Buffer.concat([be32(0), be32(0), pascal(name), ...(opts.divider ? [tag('lsct', be32(opts.divider))] : [])]);
        const record = Buffer.concat([
            be32(rect[1]), be32(rect[0]), be32(rect[3]), be32(rect[2]), be16(3),
            ...[0, 1, 2].map((c) => Buffer.concat([be16(c), be32(planes[c].length)])),
            Buffer.from('8BIM'), Buffer.from(opts.blend || 'norm'), Buffer.from([opts.opacity ?? 255, 0, opts.hidden ? 2 : 0, 0]), be32(extra.length), extra,
        ]);
        return { record, planes };
    };
    // Layer order in the file is bottom to top; a group is a divider layer (type 3) below and a folder layer (type 1) above.
    const list = [
        layer('Background', [0, 0, width, height], { channel: 0 }),
        layer('</Layer group>', [0, 0, 0, 0], { divider: 3 }),
        layer('Hidden shape', [4, 4, 20, 20], { channel: 1, hidden: true, blend: 'mul ', opacity: 128 }),
        layer('Shape', [10, 10, 40, 30], { channel: 2, opacity: 200 }),
        layer('Group 1', [0, 0, 0, 0], { divider: 1 }),
    ];
    const infoBody = Buffer.concat([be16(list.length), ...list.map((l) => l.record), ...list.flatMap((l) => l.planes)]);
    const padded = infoBody.length % 2 ? Buffer.concat([infoBody, Buffer.alloc(1)]) : infoBody;
    const layerInfo = Buffer.concat([be32(padded.length), padded]);
    const layerAndMask = Buffer.concat([be32(layerInfo.length + 4), layerInfo, be32(0)]);
    const composite = Buffer.concat([be16(0), ...[0, 1, 2].map((c) => {
        const p = Buffer.alloc(width * height);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) p[y * width + x] = c === 0 ? (x * 255) / width : c === 1 ? (y * 255) / height : 128;
        return p;
    })]);
    return Buffer.concat([header, be32(0), be32(0), layerAndMask, composite]);
}
export const psdHuge = () => hugeHeader(Buffer.from('8BPS'), 2, 300000, 300000);
function hugeHeader(sig, version, w, h) {
    return Buffer.concat([sig, be16(version), Buffer.alloc(6), be16(3), be32(h), be32(w), be16(8), be16(3), be32(0), be32(0), be32(0), be16(0)]);
}
/** A version 1 header claiming 30000 x 30000 pixels (900 megapixels) with no image data. */
export const psdOverCap = () => hugeHeader(Buffer.from('8BPS'), 1, 30000, 30000);

// ------------------------------------------------------------------ PNG and ICNS
export function makePng(width, height, rgb = [200, 60, 60]) {
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (type, data) => { const t = Buffer.concat([Buffer.from(type), data]); return Buffer.concat([be32(data.length), t, be32(crc(t))]); };
    const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const o = y * (width * 3 + 1) + 1 + x * 3; raw[o] = (rgb[0] + x) % 256; raw[o + 1] = (rgb[1] + y) % 256; raw[o + 2] = rgb[2]; }
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', Buffer.concat([be32(width), be32(height), Buffer.from([8, 2, 0, 0, 0])])), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** ICNS run-length packing using literal runs only (valid, simple). */
function icnsLiterals(plane) {
    const out = [];
    for (let i = 0; i < plane.length; i += 128) { const n = Math.min(128, plane.length - i); out.push(n - 1, ...plane.subarray(i, i + n)); }
    return Buffer.from(out);
}

export function makeIcns() {
    const chunk = (type, data) => Buffer.concat([Buffer.from(type), be32(data.length + 8), data]);
    const planes = (size, f) => [0, 1, 2].map((c) => icnsLiterals(Buffer.from(Array.from({ length: size * size }, (_, i) => f(c, i % size, Math.floor(i / size))))));
    const chunks = [
        chunk('ic07', makePng(128, 128)),
        chunk('ic08', makePng(256, 256, [30, 120, 200])),
        chunk('is32', Buffer.concat(planes(16, (c, x, y) => (c === 0 ? x * 16 : c === 1 ? y * 16 : 100)))),
        chunk('s8mk', Buffer.from(Array.from({ length: 256 }, (_, i) => ((i % 16) + Math.floor(i / 16)) % 2 ? 255 : 128))),
        chunk('ic04', Buffer.concat([Buffer.from('ARGB'), icnsLiterals(Buffer.alloc(256, 255)), ...planes(16, (c, x, y) => (c === 0 ? 255 - x * 16 : c === 1 ? y * 16 : 60))])),
        chunk('ic09', Buffer.concat([Buffer.from([0, 0, 0, 0x0c, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a]), Buffer.alloc(32)])),
    ];
    const body = Buffer.concat(chunks);
    return Buffer.concat([Buffer.from('icns'), be32(body.length + 8), body]);
}
/** An ICNS whose chunk table claims a chunk longer than the file. */
export function icnsDamaged() {
    const good = makeIcns();
    good.writeUInt32BE(0x7fffffff, 12);
    return good;
}

// ------------------------------------------------------------------ fonts
/** An OpenType (CFF) font made with opentype.js: `count` glyphs, names, a licence and a designer. */
export function makeFont({ count = 300, family = 'UV Sample' } = {}) {
    const opentype = require(join(root, 'src', 'webview', 'libs', 'opentype.min.js'));
    const glyphs = [new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 650, path: new opentype.Path() })];
    for (let i = 1; i < count; i++) {
        const path = new opentype.Path();
        const w = 100 + (i % 5) * 60;
        path.moveTo(80, 0); path.lineTo(80, 700 - (i % 7) * 40); path.lineTo(80 + w, 700 - (i % 7) * 40); path.lineTo(80 + w, 0); path.close();
        const unicode = i < 26 ? 64 + i : i < 52 ? 71 + i : 0x4e00 + i;
        glyphs.push(new opentype.Glyph({ name: 'g' + i, unicode, advanceWidth: 400 + w, path }));
    }
    const font = new opentype.Font({
        familyName: family, styleName: 'Regular', unitsPerEm: 1000, ascender: 800, descender: -200, glyphs,
        designer: 'Ultimate Viewer test author', license: 'Public domain, generated for tests.', licenseURL: 'https://example.invalid/license',
        description: 'A test font whose glyphs are bars.', copyright: 'No copyright claimed', version: 'Version 1.000',
    });
    return Buffer.from(font.toArrayBuffer());
}

/** Wraps an sfnt (ttf or otf) as WOFF 1 using zlib. */
export function makeWoff(sfnt) {
    const numTables = sfnt.readUInt16BE(4);
    const tables = [];
    for (let i = 0; i < numTables; i++) {
        const o = 12 + i * 16;
        const offset = sfnt.readUInt32BE(o + 8);
        const length = sfnt.readUInt32BE(o + 12);
        const data = sfnt.subarray(offset, offset + length);
        const packed = deflateSync(data);
        tables.push({ tag: sfnt.subarray(o, o + 4), checksum: sfnt.readUInt32BE(o + 4), data: packed.length < length ? packed : data, length });
    }
    let offset = 44 + numTables * 20;
    const dir = [];
    const bodies = [];
    for (const t of tables) {
        const entry = Buffer.alloc(20);
        t.tag.copy(entry, 0); entry.writeUInt32BE(offset, 4); entry.writeUInt32BE(t.data.length, 8); entry.writeUInt32BE(t.length, 12); entry.writeUInt32BE(t.checksum, 16);
        dir.push(entry);
        const pad = (4 - (t.data.length % 4)) % 4;
        bodies.push(t.data, Buffer.alloc(pad));
        offset += t.data.length + pad;
    }
    const head = Buffer.alloc(44);
    head.write('wOFF', 0); sfnt.copy(head, 4, 0, 4); head.writeUInt32BE(offset, 8); head.writeUInt16BE(numTables, 12); head.writeUInt32BE(sfnt.length, 16);
    return Buffer.concat([head, ...dir, ...bodies]);
}

/** A font cut off in the middle of its tables. */
export const fontTruncated = () => makeFont().subarray(0, 600);
/** A font whose maxp table claims 65535 glyphs while the other tables describe a few. */
export function fontAbsurdGlyphs() {
    const font = makeFont({ count: 20 });
    const numTables = font.readUInt16BE(4);
    for (let i = 0; i < numTables; i++) {
        const o = 12 + i * 16;
        if (font.subarray(o, o + 4).toString() === 'maxp') font.writeUInt16BE(65535, font.readUInt32BE(o + 8) + 4);
    }
    return font;
}

// ------------------------------------------------------------------ draw.io
const PAGE_ONE = `<mxGraphModel dx="800" dy="600" grid="1" pageWidth="827" pageHeight="1169"><root>
<mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="start" value="Start" style="ellipse;whiteSpace=wrap;html=1;fillColor=#d5e8d4;strokeColor=#82b366;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="100" height="60" as="geometry"/></mxCell>
<mxCell id="step" value="Check the request &amp;amp; reply" style="rounded=1;whiteSpace=wrap;html=1;fillColor=#dae8fc;strokeColor=#6c8ebf;" vertex="1" parent="1"><mxGeometry x="200" y="40" width="140" height="60" as="geometry"/></mxCell>
<mxCell id="decide" value="Valid?" style="rhombus;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="400" y="30" width="100" height="80" as="geometry"/></mxCell>
<mxCell id="db" value="Database" style="shape=cylinder3;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="420" y="200" width="60" height="80" as="geometry"/></mxCell>
<mxCell id="lane" value="Team lane" style="swimlane;whiteSpace=wrap;html=1;startSize=24;" vertex="1" parent="1"><mxGeometry x="40" y="180" width="300" height="140" as="geometry"/></mxCell>
<mxCell id="child" value="Inside the lane" style="rounded=0;whiteSpace=wrap;html=1;" vertex="1" parent="lane"><mxGeometry x="40" y="50" width="120" height="50" as="geometry"/></mxCell>
<mxCell id="cloud" value="Cloud" style="ellipse;shape=cloud;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="560" y="30" width="120" height="80" as="geometry"/></mxCell>
<mxCell id="stencil" value="Stencil" style="shape=mxgraph.aws4.lambda;fillColor=#ffe6cc;" vertex="1" parent="1"><mxGeometry x="560" y="200" width="80" height="60" as="geometry"/></mxCell>
<mxCell id="e1" value="go" style="edgeStyle=none;html=1;endArrow=block;" edge="1" parent="1" source="start" target="step"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e2" style="edgeStyle=orthogonalEdgeStyle;html=1;dashed=1;" edge="1" parent="1" source="step" target="decide"><mxGeometry relative="1" as="geometry"/></mxCell>
<mxCell id="e3" value="yes" style="html=1;endArrow=open;startArrow=oval;" edge="1" parent="1" source="decide" target="db"><mxGeometry relative="1" as="geometry"><Array as="points"><mxPoint x="450" y="150"/></Array></mxGeometry></mxCell>
<mxCell id="e4" style="html=1;endArrow=diamond;endFill=0;" edge="1" parent="1" source="decide" target="cloud"><mxGeometry relative="1" as="geometry"/></mxCell>
</root></mxGraphModel>`;
const PAGE_TWO = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
<mxCell id="n1" value="Second page" style="note;whiteSpace=wrap;html=1;" vertex="1" parent="1"><mxGeometry x="60" y="60" width="140" height="80" as="geometry"/></mxCell>
<mxCell id="n2" value="Actor" style="shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;" vertex="1" parent="1"><mxGeometry x="260" y="50" width="30" height="60" as="geometry"/></mxCell>
<mxCell id="n3" value="Line one&lt;br&gt;Line two" style="text;html=1;align=left;" vertex="1" parent="1"><mxGeometry x="60" y="180" width="140" height="40" as="geometry"/></mxCell>
</root></mxGraphModel>`;

export const drawioPlain = () => `<mxfile host="test"><diagram id="p1" name="Flow">${PAGE_ONE}</diagram><diagram id="p2" name="Notes">${PAGE_TWO}</diagram></mxfile>\n`;
const compress = (xml) => deflateRawSync(Buffer.from(encodeURIComponent(xml), 'latin1')).toString('base64');
export const drawioCompressed = () => `<mxfile host="test"><diagram id="p1" name="Flow">${compress(PAGE_ONE)}</diagram><diagram id="p2" name="Notes">${compress(PAGE_TWO)}</diagram></mxfile>\n`;
/** A file with internal entities that expand (billion laughs) if a parser allows it. */
export const drawioEntities = () => `<?xml version="1.0"?>\n<!DOCTYPE lol [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]>\n<mxfile><diagram name="Bomb"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="x" value="&c;" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>\n`;
/** A compressed page that inflates to `megabytes` MB of zeros (default 1 GB) from about 1 MB of input. */
export function drawioInflateBomb(megabytes = 1024) {
    const block = Buffer.alloc(16 * 1024 * 1024);
    const stream = createDeflateRaw();
    const chunks = [];
    stream.on('data', (c) => chunks.push(c));
    return new Promise((resolve, reject) => {
        stream.on('end', () => resolve(`<mxfile><diagram name="Bomb">${Buffer.concat(chunks).toString('base64')}</diagram></mxfile>\n`));
        stream.on('error', reject);
        for (let i = 0; i < megabytes / 16; i++) stream.write(block);
        stream.end();
    });
}
