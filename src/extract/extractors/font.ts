import { inflateSync } from 'node:zlib';
import { asciiAt } from '../bytes';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import type { Extractor } from './types';

const NAME_IDS: Record<number, string> = { 0: 'copyright', 1: 'family', 2: 'subfamily', 3: 'uniqueId', 4: 'fullName', 5: 'version', 6: 'postScriptName', 7: 'trademark', 8: 'manufacturer', 9: 'designer', 13: 'license', 14: 'licenseUrl' };

function u16(b: Uint8Array, o: number): number {
    return o + 2 <= b.length ? (b[o] << 8) | b[o + 1] : 0;
}

function u32(b: Uint8Array, o: number): number {
    return o + 4 <= b.length ? ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0 : 0;
}

function utf16be(b: Uint8Array): string {
    let s = '';
    for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode((b[i] << 8) | b[i + 1]);
    return s;
}

function parseName(table: Uint8Array, ctx: Ctx): void {
    const count = Math.min(u16(table, 2), 500);
    const strings = u16(table, 4);
    for (let i = 0; i < count; i++) {
        const r = 6 + i * 12;
        const platform = u16(table, r);
        const id = u16(table, r + 6);
        const len = u16(table, r + 8);
        const off = strings + u16(table, r + 10);
        const key = NAME_IDS[id];
        if (!key || off + len > table.length || ctx.metadata[key] !== undefined) continue;
        const raw = table.subarray(off, off + len);
        ctx.meta(key, platform === 3 || platform === 0 ? utf16be(raw) : new TextDecoder('latin1').decode(raw));
    }
}

function run(ctx: Ctx): void {
    let b = ctx.bytes;
    const tag = asciiAt(b, 0, 4);
    if (tag === 'ttcf') {
        ctx.meta('collection', true);
        ctx.meta('fonts', u32(b, 8));
        b = b.subarray(u32(b, 12));
    }
    const tagNow = asciiAt(b, 0, 4);
    if (tagNow === 'wOF2') {
        ctx.meta('format', 'woff2');
        ctx.warn('WOFF2 name tables are Brotli-compressed and not read here. Only the container type is reported.');
        ctx.cover('name table', 'no');
        return;
    }
    const woff = tagNow === 'wOFF';
    ctx.meta('format', woff ? 'woff' : tagNow === 'OTTO' ? 'otf' : 'ttf');
    const numTables = woff ? u16(b, 12) : u16(b, 4);
    if (numTables === 0 || numTables > 200) throw new ExtractFault('corrupt', 'The font table directory is invalid.');
    const dirStart = woff ? 44 : 12;
    const recSize = woff ? 20 : 16;
    const tables: string[] = [];
    for (let i = 0; i < numTables; i++) {
        const r = dirStart + i * recSize;
        if (r + recSize > b.length) throw new ExtractFault('corrupt', 'The font table directory is truncated.');
        const name = asciiAt(b, r, 4);
        tables.push(name);
        if (name !== 'name') continue;
        const offset = woff ? u32(b, r + 4) : u32(b, r + 8);
        const length = woff ? u32(b, r + 8) : u32(b, r + 12);
        const orig = woff ? u32(b, r + 12) : length;
        if (offset + length > b.length || orig > 2 * 1024 * 1024) throw new ExtractFault('corrupt', 'The font name table is out of range.');
        const raw = b.subarray(offset, offset + length);
        let table = raw;
        if (woff && length < orig) {
            try { table = new Uint8Array(inflateSync(raw, { maxOutputLength: orig + 16 })); } catch { throw new ExtractFault('corrupt', 'The WOFF name table could not be decompressed.'); }
        }
        parseName(table, ctx);
    }
    ctx.meta('tables', tables.join(','));
    ctx.cover('name table', 'yes');
    ctx.cover('glyphs', 'no');
}

export const fontExtractor: Extractor = {
    async describe(ctx) { run(ctx); },
    async read(ctx) {
        run(ctx);
        ctx.sink.line(`Font: ${ctx.name}`);
        for (const [k, v] of Object.entries(ctx.metadata)) ctx.sink.line(`${k}: ${v}`);
    },
};
