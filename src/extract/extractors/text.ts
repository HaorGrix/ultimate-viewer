import { cleanText, countLines, decodeText, sliceLines } from '../bytes';
import type { Ctx } from '../context';
import { htmlToText } from './html';
import type { Extractor } from './types';

const NL = 10;

/** Byte offsets of the start of line `from` (one-based) and the end of line `to`, scanning bytes so no full decode is needed. */
function lineByteRange(bytes: Uint8Array, from: number, to: number): [number, number] {
    let line = 1;
    let start = from <= 1 ? 0 : -1;
    let end = bytes.length;
    for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] !== NL) continue;
        line++;
        if (line === from) start = i + 1;
        if (line === to + 1) { end = i; break; }
    }
    return [start < 0 ? bytes.length : start, end];
}

function isUtf16(bytes: Uint8Array): boolean {
    return bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff));
}

function countNewlines(bytes: Uint8Array): number {
    let n = 0;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] === NL) n++;
    return bytes.length === 0 ? 0 : bytes[bytes.length - 1] === NL ? n : n + 1;
}

function describeText(ctx: Ctx): void {
    const head = decodeText(ctx.bytes.subarray(0, Math.min(ctx.bytes.length, 65536)));
    ctx.meta('encoding', head.encoding);
    ctx.structure.lines = isUtf16(ctx.bytes) ? countLines(decodeText(ctx.bytes).text) : countNewlines(ctx.bytes);
}

function readPlain(ctx: Ctx): void {
    const sel = ctx.selector.lines;
    let bytes = ctx.bytes;
    let offsetNote = '';
    if (sel && !isUtf16(bytes)) {
        const [a, b] = lineByteRange(bytes, sel[0], sel[1]);
        bytes = bytes.subarray(a, b);
        offsetNote = `lines ${sel[0]}-${sel[1]}`;
    }
    // Decode at most four bytes per allowed character; the rest cannot fit anyway.
    const maxBytes = ctx.limits.maxCharacters * 4 + 8;
    const cut = bytes.length > maxBytes;
    const decoded = decodeText(cut ? bytes.subarray(0, maxBytes) : bytes);
    let text = decoded.text;
    if (sel && isUtf16(ctx.bytes)) text = sliceLines(text, sel[0], sel[1]);
    ctx.meta('encoding', decoded.encoding);
    if (offsetNote) ctx.meta('lines', offsetNote);
    if (!ctx.sink.add(cleanText(text)) || cut) ctx.sink.truncated = true;
    ctx.cover('text content', 'yes');
}

function xmlDoctypeCheck(ctx: Ctx, text: string): void {
    if (/<!ENTITY/i.test(text)) ctx.more('The XML declares entities. They are shown as text and never expanded.');
}

export const plainTextExtractor: Extractor = {
    async describe(ctx) { describeText(ctx); },
    async read(ctx) {
        describeText(ctx);
        readPlain(ctx);
        if (ctx.kind === 'xml') xmlDoctypeCheck(ctx, ctx.sink.toString());
        if (ctx.kind === 'json' && ctx.bytes.length > ctx.limits.maxCharacters * 4) ctx.warn('Large JSON is returned as raw text; it is not parsed.');
        ctx.cover('formatting', 'no');
    },
};

export const htmlExtractor: Extractor = {
    async describe(ctx) {
        describeText(ctx);
        const decoded = decodeText(ctx.bytes.subarray(0, Math.min(ctx.bytes.length, 262144)));
        const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(decoded.text);
        if (t) ctx.meta('title', t[1].replace(/\s+/g, ' ').trim());
    },
    async read(ctx) {
        const decoded = decodeText(ctx.bytes.length > 64 * 1024 * 1024 ? ctx.bytes.subarray(0, 64 * 1024 * 1024) : ctx.bytes);
        const r = htmlToText(decoded.text, ctx.limits.maxCharacters * 10);
        ctx.meta('encoding', decoded.encoding);
        ctx.meta('title', r.title);
        if (r.scriptsSkipped) ctx.warn(`${r.scriptsSkipped} script, style or frame element(s) were dropped unread.`);
        if (r.hiddenSkipped) ctx.more(`${r.hiddenSkipped} hidden element(s) were dropped. Hidden content can carry instructions; it was not returned.`);
        let text = r.text;
        if (ctx.selector.lines) text = sliceLines(text, ctx.selector.lines[0], ctx.selector.lines[1]);
        ctx.structure.lines = countLines(r.text);
        if (!ctx.sink.add(cleanText(text))) ctx.sink.truncated = true;
        ctx.cover('visible text', 'yes');
        ctx.cover('scripts and styles', 'no');
        ctx.cover('hidden elements', 'no');
        ctx.cover('images', 'partial');
    },
};
