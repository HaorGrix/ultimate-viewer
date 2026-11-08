import { asciiAt, startsWith } from '../bytes';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import type { Extractor } from './types';

type Meta = Record<string, string | number | boolean>;

function u16(b: Uint8Array, o: number, le: boolean): number {
    return o + 2 <= b.length ? (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]) : 0;
}

function u32(b: Uint8Array, o: number, le: boolean): number {
    return o + 4 <= b.length ? (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0) : 0;
}

const EXIF_TAGS: Record<number, string> = { 0x010e: 'description', 0x010f: 'cameraMake', 0x0110: 'cameraModel', 0x0112: 'orientation', 0x0131: 'software', 0x0132: 'dateTime', 0x013b: 'artist', 0x8298: 'copyright' };

function readExif(b: Uint8Array, start: number, end: number, out: Meta): void {
    const le = b[start] === 0x49;
    if (u16(b, start + 2, le) !== 42) return;
    const ifd0 = start + u32(b, start + 4, le);
    const walk = (ifd: number, depth: number): void => {
        if (depth > 2 || ifd + 2 > end) return;
        const n = Math.min(u16(b, ifd, le), 200);
        for (let i = 0; i < n; i++) {
            const e = ifd + 2 + i * 12;
            if (e + 12 > end) return;
            const tag = u16(b, e, le);
            const type = u16(b, e + 2, le);
            const count = u32(b, e + 4, le);
            if (tag === 0x8825) out.hasGps = true;
            if (tag === 0x8769) walk(start + u32(b, e + 8, le), depth + 1);
            const name = EXIF_TAGS[tag];
            if (!name) continue;
            if (type === 2) {
                const at = count > 4 ? start + u32(b, e + 8, le) : e + 8;
                out[name] = asciiAt(b, at, Math.min(count, 256)).replace(/\0+$/, '').trim();
            } else if (type === 3) out[name] = u16(b, e + 8, le);
        }
    };
    walk(ifd0, 0);
}

function png(b: Uint8Array, out: Meta): void {
    out.width = u32(b, 16, false);
    out.height = u32(b, 20, false);
    out.bitDepth = b[24];
    out.colorType = ['grayscale', '', 'rgb', 'palette', 'grayscale+alpha', '', 'rgba'][b[25]] ?? String(b[25]);
    let pos = 8;
    let texts = 0;
    while (pos + 12 <= b.length && texts < 50) {
        const len = u32(b, pos, false);
        const type = asciiAt(b, pos + 4, 4);
        if (len > b.length) break;
        if (type === 'tEXt' || type === 'iTXt') {
            const data = b.subarray(pos + 8, pos + 8 + Math.min(len, 4096));
            const zero = data.indexOf(0);
            if (zero > 0) {
                const key = new TextDecoder('latin1').decode(data.subarray(0, zero));
                let textStart = zero + 1;
                let compressed = false;
                if (type === 'iTXt') {
                    compressed = data[zero + 1] === 1;
                    const lang = data.indexOf(0, zero + 3);
                    const translated = lang < 0 ? -1 : data.indexOf(0, lang + 1);
                    textStart = translated < 0 ? data.length : translated + 1;
                }
                if (!compressed) { out[`text.${key}`] = new TextDecoder(type === 'iTXt' ? 'utf-8' : 'latin1').decode(data.subarray(textStart)).slice(0, 500); texts++; }
            }
        } else if (type === 'eXIf') readExif(b, pos + 8, Math.min(b.length, pos + 8 + len), out);
        else if (type === 'IEND') break;
        pos += 12 + len;
    }
}

function jpeg(b: Uint8Array, out: Meta): void {
    let pos = 2;
    while (pos + 4 <= b.length) {
        if (b[pos] !== 0xff) { pos++; continue; }
        const marker = b[pos + 1];
        if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { pos += 2; continue; }
        const len = u16(b, pos + 2, false);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            out.height = u16(b, pos + 5, false);
            out.width = u16(b, pos + 7, false);
            out.components = b[pos + 9];
            out.progressive = marker === 0xc2;
            if (out.width !== undefined) break;
        }
        if (marker === 0xe1 && asciiAt(b, pos + 4, 4) === 'Exif') readExif(b, pos + 10, pos + 2 + len, out);
        if (marker === 0xda || len < 2) break;
        pos += 2 + len;
    }
}

function webp(b: Uint8Array, out: Meta): void {
    const fourcc = asciiAt(b, 12, 4);
    out.variant = fourcc.trim();
    if (fourcc === 'VP8X') { out.width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16)); out.height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16)); out.animated = (b[20] & 2) !== 0; }
    else if (fourcc === 'VP8L') { const v = u32(b, 21, true); out.width = (v & 0x3fff) + 1; out.height = ((v >> 14) & 0x3fff) + 1; }
    else if (fourcc === 'VP8 ') { out.width = u16(b, 26, true) & 0x3fff; out.height = u16(b, 28, true) & 0x3fff; }
}

function tiff(b: Uint8Array, out: Meta): void {
    const le = b[0] === 0x49;
    const ifd = u32(b, 4, le);
    const n = Math.min(u16(b, ifd, le), 100);
    for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        const tag = u16(b, e, le);
        const val = u16(b, e + 2, le) === 3 ? u16(b, e + 8, le) : u32(b, e + 8, le);
        if (tag === 0x0100) out.width = val;
        if (tag === 0x0101) out.height = val;
    }
    readExif(b, 0, b.length, out);
}

function summarize(ctx: Ctx): Meta {
    const b = ctx.bytes;
    const out: Meta = {};
    if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) { out.format = 'png'; png(b, out); }
    else if (startsWith(b, [0xff, 0xd8])) { out.format = 'jpeg'; jpeg(b, out); }
    else if (asciiAt(b, 0, 3) === 'GIF') { out.format = 'gif'; out.width = u16(b, 6, true); out.height = u16(b, 8, true); }
    else if (asciiAt(b, 0, 4) === 'RIFF' && asciiAt(b, 8, 4) === 'WEBP') { out.format = 'webp'; webp(b, out); }
    else if (asciiAt(b, 0, 2) === 'BM') { out.format = 'bmp'; out.width = u32(b, 18, true); out.height = Math.abs(u32(b, 22, true) | 0); }
    else if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42) || (b[0] === 0x4d && b[1] === 0x4d && b[3] === 42)) { out.format = 'tiff'; tiff(b, out); }
    else if (startsWith(b, [0, 0, 1, 0])) { out.format = 'ico'; out.images = u16(b, 4, true); out.width = b[6] || 256; out.height = b[7] || 256; }
    else if (asciiAt(b, 4, 8).startsWith('ftyp')) { out.format = asciiAt(b, 8, 4).trim() || 'heif'; }
    else throw new ExtractFault('unsupported', 'The image format is not recognised.');
    return out;
}

function run(ctx: Ctx, describeOnly: boolean): void {
    const info = summarize(ctx);
    ctx.meta('bytes', ctx.bytes.length);
    for (const [k, v] of Object.entries(info)) ctx.meta(k, v);
    ctx.cover('type, size and dimensions', 'yes');
    ctx.cover('EXIF and PNG text fields', 'yes');
    ctx.cover('pixels and OCR', 'no');
    if (info.hasGps) ctx.warn('The image carries GPS location data. The coordinates are not extracted.');
    if (describeOnly) return;
    ctx.sink.line(`Image: ${ctx.name}`);
    for (const [k, v] of Object.entries(ctx.metadata)) ctx.sink.line(`${k}: ${v}`);
    ctx.sink.line('No pixel data is read. Text inside the picture is not recognised (no OCR).');
}

export const imageExtractor: Extractor = {
    async describe(ctx) { run(ctx, true); },
    async read(ctx) { run(ctx, false); },
};
