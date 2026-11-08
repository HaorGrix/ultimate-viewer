import { createGunzip } from 'node:zlib';
import { decodeText, hexPreview, looksLikeText } from '../bytes';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import type { EntryInfo } from '../types';
import { ZipArchive, isUnsafeEntryName } from '../zip';
import type { Extractor } from './types';

const ARCHIVE_NAME = /\.(zip|jar|7z|tar|tgz|gz|bz2|xz|zst|rar|cab|apk|vsix|docx|xlsx|pptx|odt|ods|odp|epub)$/i;

interface RawEntry extends EntryInfo {
    /** Byte offset of the data inside the (decompressed) tar stream. */
    dataOffset?: number;
}

async function gunzipPrefix(bytes: Uint8Array, cap: number): Promise<{ data: Uint8Array; truncated: boolean }> {
    return new Promise((resolve, reject) => {
        const gz = createGunzip();
        const chunks: Buffer[] = [];
        let total = 0;
        let done = false;
        const finish = (truncated: boolean): void => {
            if (done) return;
            done = true;
            gz.destroy();
            const merged = Buffer.concat(chunks, Math.min(total, cap));
            resolve({ data: new Uint8Array(merged.buffer, merged.byteOffset, Math.min(merged.length, cap)), truncated });
        };
        gz.on('data', (chunk: Buffer) => {
            chunks.push(chunk);
            total += chunk.length;
            if (total >= cap) finish(true);
        });
        gz.on('end', () => finish(false));
        gz.on('error', () => { if (!done) { done = true; reject(new ExtractFault('corrupt', 'The gzip stream is damaged or truncated.')); } });
        gz.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    });
}

function octal(bytes: Uint8Array, start: number, len: number): number {
    if (bytes[start] & 0x80) {
        let v = 0;
        for (let i = 1; i < len; i++) v = v * 256 + bytes[start + i];
        return v;
    }
    let s = '';
    for (let i = start; i < start + len && bytes[i] !== 0 && bytes[i] !== 0x20; i++) s += String.fromCharCode(bytes[i]);
    return s === '' ? 0 : parseInt(s, 8);
}

function cstr(bytes: Uint8Array, start: number, len: number): string {
    let end = start;
    while (end < start + len && bytes[end] !== 0) end++;
    return new TextDecoder('utf-8').decode(bytes.subarray(start, end));
}

function validTarHeader(bytes: Uint8Array, at: number): boolean {
    if (at + 512 > bytes.length) return false;
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : bytes[at + i];
    return sum === octal(bytes, at + 148, 8);
}

function parseTar(ctx: Ctx, tar: Uint8Array): { entries: RawEntry[]; truncated: boolean } {
    const entries: RawEntry[] = [];
    let pos = 0;
    let longName: string | undefined;
    let paxPath: string | undefined;
    let truncated = false;
    let declared = 0;
    while (pos + 512 <= tar.length) {
        ctx.check();
        if (tar.subarray(pos, pos + 512).every((b) => b === 0)) break;
        if (!validTarHeader(tar, pos)) throw new ExtractFault('corrupt', 'The tar header checksum is wrong: the archive is damaged.');
        const type = String.fromCharCode(tar[pos + 156] || 48);
        const size = octal(tar, pos + 124, 12);
        const prefix = cstr(tar, pos + 345, 155);
        let name = cstr(tar, pos + 0, 100);
        if (prefix && cstr(tar, pos + 257, 5) === 'ustar') name = `${prefix}/${name}`;
        const dataOffset = pos + 512;
        const next = dataOffset + Math.ceil(size / 512) * 512;
        if (type === 'L') { longName = cstr(tar, dataOffset, Math.min(size, 4096)); pos = next; continue; }
        if (type === 'x') {
            const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(new TextDecoder().decode(tar.subarray(dataOffset, dataOffset + Math.min(size, 8192))));
            if (m) paxPath = m[1];
            pos = next;
            continue;
        }
        if (type === 'g' || type === 'K') { pos = next; continue; }
        const finalName = paxPath ?? longName ?? name;
        longName = undefined;
        paxPath = undefined;
        declared += size;
        if (entries.length >= ctx.limits.maxEntries) { truncated = true; break; }
        entries.push({ name: finalName, size, directory: type === '5' || finalName.endsWith('/'), encrypted: false, unsafeName: isUnsafeEntryName(finalName) || type === '2' || type === '1' || type === '3' || type === '4', dataOffset });
        pos = next;
    }
    if (declared > ctx.limits.maxUncompressedBytes) ctx.warn('The archive declares more data than the total size limit.');
    return { entries, truncated };
}

function nestedMark(name: string): string {
    return ARCHIVE_NAME.test(name) ? ' (nested archive: listed, not opened)' : '';
}

function listing(ctx: Ctx, entries: readonly EntryInfo[], title: string): void {
    ctx.sink.line(`${title}: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`);
    for (const e of entries) {
        if (!ctx.sink.line(`${e.directory ? 'dir ' : 'file'} ${e.name}${e.directory ? '' : ` (${e.size} bytes)`}${e.encrypted ? ' [encrypted]' : ''}${e.unsafeName ? ' [unsafe name: never written to disk]' : ''}${nestedMark(e.name)}`)) break;
    }
}

function entryContent(ctx: Ctx, name: string, data: Uint8Array): void {
    ctx.sink.line(`=== ${name} (${data.length} bytes) ===`);
    if (looksLikeText(data)) {
        const cut = data.length > ctx.limits.maxCharacters * 4;
        const decoded = decodeText(cut ? data.subarray(0, ctx.limits.maxCharacters * 4) : data);
        let text = decoded.text;
        const sel = ctx.selector.lines;
        if (sel) text = text.split('\n').slice(Math.max(0, sel[0] - 1), sel[1]).join('\n');
        if (!ctx.sink.add(text) || cut) ctx.sink.truncated = true;
    } else {
        ctx.sink.line('binary entry; hex preview of the first 256 bytes:');
        ctx.sink.line(hexPreview(data));
    }
}

function assertSelectable(ctx: Ctx, entries: readonly EntryInfo[]): EntryInfo {
    const want = ctx.selector.entry as string;
    const hit = entries.find((e) => e.name === want);
    if (!hit) throw new ExtractFault('invalid-argument', `The archive has no entry named "${want}".`);
    if (hit.directory) throw new ExtractFault('invalid-argument', `"${want}" is a directory.`);
    return hit;
}

async function openZip(ctx: Ctx): Promise<{ zip: ZipArchive; entries: EntryInfo[] }> {
    const { archive, warnings, truncated } = ZipArchive.open(ctx.bytes, ctx.limits, false);
    for (const w of warnings) {
        if (truncated && /only the first/.test(w)) ctx.more(w);
        else ctx.warn(w);
    }
    const files = archive.entries.filter((e) => !e.directory);
    if (files.length > 0 && files.every((e) => e.encrypted)) throw new ExtractFault('password-required', 'The archive is password-protected. Passwords are never tried.');
    if (archive.entries.some((e) => e.encrypted)) ctx.warn('Some entries are encrypted and cannot be read.');
    ctx.structure.entries = archive.entries.map((e) => ({ name: e.name, size: e.size, directory: e.directory, encrypted: e.encrypted, unsafeName: e.unsafeName }));
    ctx.meta('entries', archive.entries.length);
    ctx.meta('uncompressedBytes', archive.entries.reduce((n, e) => n + e.size, 0));
    return { zip: archive, entries: ctx.structure.entries };
}

async function openTarLike(ctx: Ctx): Promise<{ tar: Uint8Array; entries: RawEntry[] } | { text: Uint8Array }> {
    let data = ctx.bytes;
    if (ctx.kind === 'gz') {
        const cap = ctx.limits.maxEntryBytes;
        const r = await gunzipPrefix(ctx.bytes, cap);
        data = r.data;
        if (r.truncated) ctx.more(`The gzip stream inflates beyond ${Math.round(cap / 1024 / 1024)} MiB; only the first ${Math.round(cap / 1024 / 1024)} MiB are read.`);
        ctx.meta('inflatedBytes', data.length);
        if (!validTarHeader(data, 0)) return { text: data };
    }
    const { entries, truncated } = parseTar(ctx, data);
    if (truncated) ctx.more(`The archive has more than ${ctx.limits.maxEntries} entries; only the first ${ctx.limits.maxEntries} are listed.`);
    ctx.structure.entries = entries.map((e) => ({ name: e.name, size: e.size, directory: e.directory, encrypted: false, unsafeName: e.unsafeName }));
    ctx.meta('entries', entries.length);
    return { tar: data, entries };
}

async function run(ctx: Ctx, describeOnly: boolean): Promise<void> {
    if (ctx.kind === '7z') throw new ExtractFault('unsupported', '7-Zip archives cannot be listed by the headless extractor yet (the 7z reader runs only in the viewer). Extract the archive and open the files, or convert it to .zip or .tar.gz.');
    ctx.cover('entry names', 'yes');
    ctx.cover('single text entries', 'yes');
    ctx.cover('nested archives', 'no');
    ctx.cover('passwords', 'no');
    if (ctx.kind === 'zip') {
        const { zip, entries } = await openZip(ctx);
        if (describeOnly) return;
        if (ctx.selector.entry !== undefined) {
            const hit = assertSelectable(ctx, entries);
            const entry = zip.find(hit.name) as NonNullable<ReturnType<ZipArchive['find']>>;
            if (entry.size >= 1024 * 1024 && entry.compressedSize > 0 && entry.size / entry.compressedSize > ctx.limits.maxCompressionRatio) throw new ExtractFault('too-large', `Entry "${hit.name}" has a suspicious compression ratio and is not read.`);
            entryContent(ctx, hit.name, zip.read(entry, ctx.limits.maxEntryBytes));
            return;
        }
        listing(ctx, entries, 'ZIP archive');
        return;
    }
    const opened = await openTarLike(ctx);
    if ('text' in opened) {
        if (describeOnly) return;
        entryContent(ctx, ctx.name.replace(/\.gz$/i, ''), opened.text);
        return;
    }
    if (describeOnly) return;
    if (ctx.selector.entry !== undefined) {
        const hit = assertSelectable(ctx, opened.entries) as RawEntry;
        const found = opened.entries.find((e) => e.name === hit.name) as RawEntry;
        if (found.size > ctx.limits.maxEntryBytes) throw new ExtractFault('too-large', `Entry "${found.name}" is larger than the entry limit.`);
        const start = found.dataOffset ?? 0;
        if (start + found.size > opened.tar.length) throw new ExtractFault('corrupt', 'The entry runs past the end of the archive (truncated).');
        entryContent(ctx, found.name, opened.tar.subarray(start, start + found.size));
        return;
    }
    listing(ctx, opened.entries, 'tar archive');
}

export const archiveExtractor: Extractor = {
    describe: (ctx) => run(ctx, true),
    read: (ctx) => run(ctx, false),
};
