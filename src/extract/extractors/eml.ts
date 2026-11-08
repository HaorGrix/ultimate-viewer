import { decodeText } from '../bytes';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { htmlToText } from './html';
import type { Extractor } from './types';

const MAX_PARTS = 200;
const MAX_MULTIPART_DEPTH = 8;
const MAX_HEADER_BYTES = 256 * 1024;

interface Part {
    headers: Map<string, string>;
    body: Uint8Array;
}

function latin1(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 8192)));
    return s;
}

function splitHeaderBody(bytes: Uint8Array): { head: string; body: Uint8Array } {
    const limit = Math.min(bytes.length, MAX_HEADER_BYTES);
    for (let i = 0; i < limit - 1; i++) {
        if (bytes[i] === 10 && bytes[i + 1] === 10) return { head: latin1(bytes.subarray(0, i)), body: bytes.subarray(i + 2) };
        if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10) return { head: latin1(bytes.subarray(0, i)), body: bytes.subarray(i + 4) };
    }
    return { head: latin1(bytes.subarray(0, limit)), body: new Uint8Array(0) };
}

function parseHeaders(head: string): Map<string, string> {
    const map = new Map<string, string>();
    const unfolded = head.replace(/\r?\n[ \t]+/g, ' ');
    for (const line of unfolded.split(/\r?\n/)) {
        const i = line.indexOf(':');
        if (i <= 0) continue;
        const key = line.slice(0, i).trim().toLowerCase();
        if (!map.has(key)) map.set(key, line.slice(i + 1).trim());
    }
    return map;
}

function decodeWords(value: string): string {
    return value.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_m, charset: string, enc: string, data: string) => {
        try {
            const bytes = enc.toLowerCase() === 'b' ? base64(data) : qp(data.replace(/_/g, ' '), true);
            return new TextDecoder(charset.toLowerCase()).decode(bytes);
        } catch {
            return data;
        }
    });
}

function base64(s: string): Uint8Array {
    return new Uint8Array(Buffer.from(s.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64'));
}

function qp(s: string, header = false): Uint8Array {
    const text = header ? s : s.replace(/=\r?\n/g, '');
    const out: number[] = [];
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) { out.push(parseInt(text.slice(i + 1, i + 3), 16)); i += 2; } else out.push(text.charCodeAt(i) & 0xff);
    }
    return new Uint8Array(out);
}

function param(value: string | undefined, name: string): string | undefined {
    if (!value) return undefined;
    const m = new RegExp(`${name}\\*?=\\s*("([^"]*)"|[^;\\s]+)`, 'i').exec(value);
    return m ? decodeWords((m[2] ?? m[1]).replace(/^utf-8''/i, '')) : undefined;
}

function decodeBody(part: Part): Uint8Array {
    const enc = (part.headers.get('content-transfer-encoding') ?? '').toLowerCase();
    if (enc === 'base64') return base64(latin1(part.body));
    if (enc === 'quoted-printable') return qp(latin1(part.body));
    return part.body;
}

function decodeCharset(bytes: Uint8Array, contentType: string | undefined): string {
    const cs = param(contentType, 'charset');
    if (cs) {
        try { return new TextDecoder(cs.toLowerCase()).decode(bytes); } catch { /* unknown label: fall through to detection */ }
    }
    return decodeText(bytes).text;
}

interface Collected {
    text: string[];
    html: string[];
    attachments: { name: string; type: string; size: number }[];
    parts: number;
}

function walk(bytes: Uint8Array, out: Collected, depth: number): void {
    if (++out.parts > MAX_PARTS) return;
    const { head, body } = splitHeaderBody(bytes);
    const part: Part = { headers: parseHeaders(head), body };
    const type = part.headers.get('content-type') ?? 'text/plain';
    const lower = type.toLowerCase();
    if (lower.startsWith('multipart/') && depth < MAX_MULTIPART_DEPTH) {
        const boundary = param(type, 'boundary');
        if (!boundary) return;
        const text = latin1(body);
        const marker = `--${boundary}`;
        const pieces = text.split(marker).slice(1);
        for (const piece of pieces) {
            if (piece.startsWith('--')) break;
            const trimmed = piece.replace(/^\r?\n/, '');
            walk(new Uint8Array(Buffer.from(trimmed, 'latin1')), out, depth + 1);
            if (out.parts > MAX_PARTS) return;
        }
        return;
    }
    const disposition = part.headers.get('content-disposition') ?? '';
    const filename = param(disposition, 'filename') ?? param(type, 'name');
    if (filename || /^attachment/i.test(disposition)) {
        out.attachments.push({ name: filename ?? '(unnamed)', type: lower.split(';')[0], size: decodeBody(part).length });
        return;
    }
    if (lower.startsWith('text/html')) out.html.push(decodeCharset(decodeBody(part), type));
    else if (lower.startsWith('text/')) out.text.push(decodeCharset(decodeBody(part), type));
    else if (lower.startsWith('message/rfc822') && depth < MAX_MULTIPART_DEPTH) walk(body, out, depth + 1);
    else out.attachments.push({ name: filename ?? `(${lower.split(';')[0]})`, type: lower.split(';')[0], size: decodeBody(part).length });
}

function readEml(ctx: Ctx, describeOnly: boolean): void {
    if (ctx.bytes.length === 0) throw new ExtractFault('corrupt', 'The message is empty.');
    const { head } = splitHeaderBody(ctx.bytes);
    const headers = parseHeaders(head);
    if (!headers.has('from') && !headers.has('subject') && !headers.has('date') && !headers.has('to')) throw new ExtractFault('corrupt', 'The file has no email headers (From, To, Subject or Date).');
    const shown = ['from', 'to', 'cc', 'bcc', 'reply-to', 'date', 'subject', 'message-id'];
    for (const key of shown) {
        const v = headers.get(key);
        if (v) ctx.meta(key, decodeWords(v));
    }
    const out: Collected = { text: [], html: [], attachments: [], parts: 0 };
    walk(ctx.bytes, out, 0);
    ctx.structure.entries = out.attachments.map((a) => ({ name: a.name, size: a.size, directory: false, encrypted: false, unsafeName: /(^|[\\/])\.\.([\\/]|$)|^[\\/]/.test(a.name) }));
    ctx.meta('attachments', out.attachments.length);
    if (out.parts > MAX_PARTS) ctx.warn(`The message has more than ${MAX_PARTS} MIME parts; the rest are skipped.`);
    ctx.cover('headers', 'yes');
    ctx.cover('body text', 'yes');
    ctx.cover('attachment names', 'yes');
    ctx.cover('attachment contents', 'no');
    if (describeOnly) return;
    for (const key of shown) {
        const v = headers.get(key);
        if (v) ctx.sink.line(`${key.replace(/(^|-)./g, (m) => m.toUpperCase())}: ${decodeWords(v)}`);
    }
    ctx.sink.line();
    let body = out.text.join('\n\n').trim();
    if (!body && out.html.length) {
        const r = htmlToText(out.html.join('\n'), ctx.sink.cap);
        body = r.text;
        ctx.warn('The message has only an HTML body; it was converted to text.');
        if (r.hiddenSkipped) ctx.warn(`${r.hiddenSkipped} hidden HTML element(s) were dropped.`);
    }
    ctx.sink.line(body);
    if (out.attachments.length) {
        ctx.sink.line();
        ctx.sink.line('Attachments:');
        for (const a of out.attachments) ctx.sink.line(`- ${a.name} (${a.type}, ${a.size} bytes)`);
    }
}

export const emlExtractor: Extractor = {
    async describe(ctx) { readEml(ctx, true); },
    async read(ctx) { readEml(ctx, false); },
};
