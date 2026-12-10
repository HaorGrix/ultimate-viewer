import { MAX_VIDEO_CUT_EXTRA, MAX_VIDEO_CUT_PARTS, MEDIA_TOKEN_PATTERN, VIDEO_CUT_FORMATS, checkRanges, type VideoCutExtra, type VideoCutFormat, type VideoCutPart } from './videoCutCheck';
import { type BaselineKind, isBaselineKind } from './review/types';
import { ACTIONS, type AiAction, type AiContext, MAX_CUSTOM_PROMPT, MAX_MAX_CHARS, validateContext } from './webview/aiContext';
import { type Location, validateLocation } from './location';
import { EXTRACT_LIMITS, type ExtractEntry } from './archivePaths';

/** Messages the webview may send to the extension host. Everything else is dropped. */
export type WebviewMessage =
    | { type: 'ready' }
    | { type: 'contentChanged' }
    | { type: 'saveRequested' }
    | { type: 'rendered' }
    | { type: 'openAsText' }
    | { type: 'openInTextEditor' }
    | { type: 'rememberTextEditor' }
    | { type: 'openExternal' }
    | { type: 'reveal' }
    | { type: 'reloadWindow' }
    | { type: 'refresh'; discard: boolean }
    | { type: 'viewMode'; mode: ViewMode }
    | { type: 'openLink'; url: string }
    | { type: 'log'; level: 'warn' | 'error'; message: string }
    | { type: 'renderFailed'; message: string }
    | { type: 'save'; data: Uint8Array }
    | { type: 'state'; state: Record<string, unknown> }
    | { type: 'exportFile'; name: string; format: ExportFormat; data: Uint8Array }
    | { type: 'videoCut'; format: VideoCutFormat; sourceSize: number; extra: VideoCutExtra[]; parts: VideoCutPart[] }
    | { type: 'mediaSourcePick'; id: number; kind: 'video' | 'audio' }
    | { type: 'mediaSourceRead'; id: number; token: string; start: number; end: number }
    | { type: 'printFile'; name: string; data: Uint8Array }
    | { type: 'convertDocument'; target: 'md' | 'txt'; destination: 'save' | 'open' }
    | { type: 'extractArchive'; archiveName: string; entries: ExtractEntry[] }
    | { type: 'pickFileToAdd' }
    | { type: 'reviewCompare'; baseline: BaselineKind }
    | { type: 'reviewAccept' }
    | { type: 'reviewRevert'; baseline: BaselineKind }
    | { type: 'reviewUndoRevert' }
    | { type: 'reviewImage'; baseline: BaselineKind }
    | { type: 'aiTargets' }
    | { type: 'askAi'; action: AiAction; prompt?: string; targetId: string; context: AiContext }
    | { type: 'error'; message: string }
    | { type: 'copyLink'; location: Location }
    | { type: 'pdfPoint'; page: number; x: number; y: number }
    | { type: 'navigated'; ok: boolean; id?: number; place?: Location };

/** The host tells the page that the extension's files on disk changed after the host started. The page shows a reload bar. */
export const UPDATED_ON_DISK_MESSAGE = { type: 'updatedOnDisk' } as const;

/** How the user chose to look at a file: the hex view, or whatever viewer the content selects. */
export type ViewMode = 'hex' | 'auto';


export type ExportFormat = 'html' | 'pdf' | 'docx' | 'csv' | 'tsv' | 'xlsx' | 'svg' | 'json' | 'md' | 'txt' | 'jsonl' | 'yaml' | 'toml' | 'xml' | 'png' | 'jpg' | 'webp' | 'avif' | 'bmp' | 'zip' | 'woff' | 'ttf' | 'otf' | 'stl' | 'obj' | 'ply' | 'kml' | 'gpx' | 'geojson' | 'pem' | 'der' | 'odt' | 'rtf' | 'ods' | 'epub' | 'sql' | 'tar' | 'tgz' | 'gz' | 'ico' | 'gif' | 'tiff' | 'wav' | 'ics' | 'vcf' | 'mbox' | 'gltf' | 'glb' | 'srt' | 'vtt' | 'bin' | 'ini' | 'csr' | 'hex' | 'lrc' | 'ass' | 'sub' | 'aiff' | 'py' | 'pptx' | 'mp3' | 'flac' | 'm4a' | 'ogg' | 'opus' | 'mid' | 'mp4' | 'mov' | 'webm';
const EXPORT_FORMATS: readonly string[] = ['html', 'pdf', 'docx', 'csv', 'tsv', 'xlsx', 'svg', 'json', 'md', 'txt', 'jsonl', 'yaml', 'toml', 'xml', 'png', 'jpg', 'webp', 'avif', 'bmp', 'zip', 'woff', 'ttf', 'otf', 'stl', 'obj', 'ply', 'kml', 'gpx', 'geojson', 'pem', 'der', 'odt', 'rtf', 'ods', 'epub', 'sql', 'tar', 'tgz', 'gz', 'ico', 'gif', 'tiff', 'wav', 'ics', 'vcf', 'mbox', 'gltf', 'glb', 'srt', 'vtt', 'bin', 'ini', 'csr', 'hex', 'lrc', 'ass', 'sub', 'aiff', 'py', 'pptx', 'mp3', 'flac', 'm4a', 'ogg', 'opus', 'mid', 'mp4', 'mov', 'webm'];
const MAX_ERROR_LENGTH = 500;
/** The most bytes one read of an added file may ask for. */
export const MAX_MEDIA_READ_BYTES = 32 * 1024 * 1024;
/** Largest view state (scroll, zoom, page, selection) the host keeps per document. */
export const MAX_STATE_BYTES = 64 * 1024;

/** Accepts a plain JSON object up to 64 KB and returns a clean copy, else null. */
export function parseViewState(value: unknown): Record<string, unknown> | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    try {
        const json = JSON.stringify(value);
        if (json.length > MAX_STATE_BYTES) return null;
        return JSON.parse(json) as Record<string, unknown>;
    } catch {
        return null;
    }
}

const MAX_EXPORT_NAME_LENGTH = 200;

/** An export file name is a bare name with the format's extension: no folders, no control characters, no leading dot. */
export function isSafeExportName(name: string, format: string): boolean {
    if (name.length === 0 || name.length > MAX_EXPORT_NAME_LENGTH) return false;
    // eslint-disable-next-line no-control-regex
    if (/[\\/:*?"<>|\u0000-\u001f]/.test(name) || name.startsWith('.')) return false;
    // 'bin' is a raw copy of a file (the hex editor): it keeps the original extension, whatever it is, or none.
    if (format === 'bin') return !name.endsWith('.') && !name.endsWith(' ');
    return name.toLowerCase().endsWith('.' + format) && name.length > format.length + 1;
}

/** True when the bytes contain the PDF header ("%PDF-") within the first 1024 bytes, where readers look for it. */
export function hasPdfHeader(data: Uint8Array): boolean {
    const head = data.subarray(0, Math.min(1024, data.byteLength));
    for (let i = 0; i + 4 < head.length; i++) {
        if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) return true;
    }
    return false;
}

/** Only web and mail links may leave the viewer. Anything else (file:, javascript:, command:) is refused. */
export function isSafeLink(url: string): boolean {
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
    } catch {
        return false;
    }
}

/** Entries sent to be written to disk: a list of names with their bytes, within the entry count and the byte budget. */
function parseExtractEntries(value: unknown, maxBytes: number): ExtractEntry[] | null {
    if (!Array.isArray(value) || value.length === 0 || value.length > EXTRACT_LIMITS.maxEntries) return null;
    const entries: ExtractEntry[] = [];
    let total = 0;
    for (const item of value) {
        if (typeof item !== 'object' || item === null) return null;
        const { path, data } = item as Record<string, unknown>;
        const bytes = toBytes(data);
        if (typeof path !== 'string' || path.length === 0 || path.length > EXTRACT_LIMITS.maxPathChars || !bytes) return null;
        total += bytes.byteLength;
        if (total > maxBytes) return null;
        entries.push({ path, data: bytes });
    }
    return entries;
}

/** Byte ranges arrive as plain bytes: 64-bit little-endian numbers, source then start then end, one triple after another. */
function decodeRanges(value: unknown): Float64Array | null {
    const raw = toBytes(value);
    if (!raw || raw.byteLength === 0 || raw.byteLength % 24 !== 0) return null;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const out = new Float64Array(raw.byteLength / 8);
    for (let i = 0; i < out.length; i += 1) out[i] = view.getFloat64(i * 8, true);
    return out;
}

function toBytes(value: unknown): Uint8Array | null {
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) {
        return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    }
    return null;
}

/**
 * Validates an untrusted message from the webview.
 * Returns null when the shape is wrong or the payload exceeds `maxBytes`.
 */
export function parseWebviewMessage(raw: unknown, maxBytes: number): WebviewMessage | null {
    if (typeof raw !== 'object' || raw === null) return null;
    const message = raw as Record<string, unknown>;

    switch (message.type) {
        case 'ready':
        case 'contentChanged':
        case 'saveRequested':
        case 'rendered':
        case 'openAsText':
        case 'openInTextEditor':
        case 'rememberTextEditor':
        case 'openExternal':
        case 'reveal':
        case 'reloadWindow':
            return { type: message.type };
        case 'refresh':
            // `discard` is the person's explicit "Reload from disk" click on the changed-file banner. Anything but true means ask first.
            return { type: 'refresh', discard: message.discard === true };
        case 'viewMode':
            return message.mode === 'hex' || message.mode === 'auto' ? { type: 'viewMode', mode: message.mode } : null;
        case 'openLink': {
            if (typeof message.url !== 'string' || message.url.length > 2048) return null;
            return isSafeLink(message.url) ? { type: 'openLink', url: message.url } : null;
        }
        case 'save': {
            const data = toBytes(message.data);
            if (!data || data.byteLength > maxBytes) return null;
            return { type: 'save', data };
        }
        case 'state': {
            const state = parseViewState(message.state);
            return state ? { type: 'state', state } : null;
        }
        case 'exportFile': {
            const data = toBytes(message.data);
            const { name, format } = message;
            if (!data || data.byteLength === 0 || data.byteLength > maxBytes) return null;
            if (typeof name !== 'string' || typeof format !== 'string' || !EXPORT_FORMATS.includes(format)) return null;
            return isSafeExportName(name, format) ? { type: 'exportFile', name, format: format as ExportFormat, data } : null;
        }
        case 'videoCut': {
            const { format, sourceSize, parts } = message;
            if (typeof format !== 'string' || !VIDEO_CUT_FORMATS.includes(format)) return null;
            if (typeof sourceSize !== 'number' || !Number.isSafeInteger(sourceSize) || sourceSize <= 0) return null;
            if (!Array.isArray(parts) || parts.length === 0 || parts.length > MAX_VIDEO_CUT_PARTS) return null;
            const extra: VideoCutExtra[] = [];
            if (message.extra !== undefined) {
                if (!Array.isArray(message.extra) || message.extra.length > MAX_VIDEO_CUT_EXTRA) return null;
                for (const item of message.extra as Record<string, unknown>[]) {
                    if (typeof item !== 'object' || item === null) return null;
                    if (typeof item.token !== 'string' || !MEDIA_TOKEN_PATTERN.test(item.token)) return null;
                    if (typeof item.size !== 'number' || !Number.isSafeInteger(item.size) || item.size <= 0) return null;
                    extra.push({ token: item.token, size: item.size });
                }
            }
            const sizes = [sourceSize, ...extra.map((e) => e.size)];
            const checked: VideoCutPart[] = [];
            for (const part of parts as Record<string, unknown>[]) {
                if (typeof part !== 'object' || part === null) return null;
                const head = toBytes(part.head);
                if (!head || head.byteLength === 0 || head.byteLength > maxBytes) return null;
                if (typeof part.name !== 'string' || !isSafeExportName(part.name, format)) return null;
                const ranges = decodeRanges(part.ranges);
                let inline: Uint8Array | undefined;
                if (part.inline !== undefined) {
                    const bytes = toBytes(part.inline);
                    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > maxBytes) return null;
                    inline = bytes;
                }
                if (!ranges || checkRanges(ranges, sizes, inline ? inline.byteLength : 0) === null) return null;
                checked.push(inline ? { name: part.name, head, ranges, inline } : { name: part.name, head, ranges });
            }
            return { type: 'videoCut', format: format as VideoCutFormat, sourceSize, extra, parts: checked };
        }
        case 'mediaSourcePick': {
            const { id, kind } = message;
            if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) return null;
            return kind === 'video' || kind === 'audio' ? { type: 'mediaSourcePick', id, kind } : null;
        }
        case 'mediaSourceRead': {
            const { id, token, start, end } = message;
            if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) return null;
            if (typeof token !== 'string' || !MEDIA_TOKEN_PATTERN.test(token)) return null;
            if (typeof start !== 'number' || typeof end !== 'number' || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return null;
            if (start < 0 || end <= start || end - start > MAX_MEDIA_READ_BYTES) return null;
            return { type: 'mediaSourceRead', id, token, start, end };
        }
        case 'printFile': {
            const data = toBytes(message.data);
            if (!data || data.byteLength === 0 || data.byteLength > maxBytes || !hasPdfHeader(data)) return null;
            return typeof message.name === 'string' && isSafeExportName(message.name, 'pdf') ? { type: 'printFile', name: message.name, data } : null;
        }
        case 'convertDocument':
            return (message.target === 'md' || message.target === 'txt') && (message.destination === 'save' || message.destination === 'open')
                ? { type: 'convertDocument', target: message.target, destination: message.destination }
                : null;
        case 'extractArchive': {
            if (typeof message.archiveName !== 'string' || message.archiveName.length === 0 || message.archiveName.length > MAX_EXPORT_NAME_LENGTH) return null;
            const entries = parseExtractEntries(message.entries, maxBytes);
            return entries ? { type: 'extractArchive', archiveName: message.archiveName, entries } : null;
        }
        case 'pickFileToAdd':
            return { type: 'pickFileToAdd' };
        case 'reviewAccept':
        case 'reviewUndoRevert':
            return { type: message.type };
        case 'reviewCompare':
        case 'reviewRevert':
        case 'reviewImage':
            return isBaselineKind(message.baseline) ? { type: message.type, baseline: message.baseline } : null;
        case 'aiTargets':
            return { type: 'aiTargets' };
        case 'askAi': {
            if (typeof message.action !== 'string' || !(ACTIONS as readonly string[]).includes(message.action)) return null;
            if (typeof message.targetId !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(message.targetId)) return null;
            if (message.prompt !== undefined && (typeof message.prompt !== 'string' || message.prompt.length > MAX_CUSTOM_PROMPT)) return null;
            if (message.action === 'ask' && (typeof message.prompt !== 'string' || message.prompt.trim() === '')) return null;
            const context = validateContext(message.context, MAX_MAX_CHARS);
            if (!context) return null;
            return { type: 'askAi', action: message.action as AiAction, ...(typeof message.prompt === 'string' ? { prompt: message.prompt } : {}), targetId: message.targetId, context };
        }
        case 'copyLink': {
            const location = validateLocation(message.location);
            return location ? { type: 'copyLink', location } : null;
        }
        case 'pdfPoint': {
            const { page, x, y } = message as { page?: unknown; x?: unknown; y?: unknown };
            if (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1 || page > 1_000_000) return null;
            if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e6 || Math.abs(y) > 1e6) return null;
            return { type: 'pdfPoint', page, x, y };
        }
        case 'navigated': {
            if (typeof message.ok !== 'boolean') return null;
            if (message.id !== undefined && !(typeof message.id === 'number' && Number.isSafeInteger(message.id) && message.id >= 0)) return null;
            const place = message.place === undefined ? null : validateLocation(message.place);
            if (message.place !== undefined && place === null) return null;
            return { type: 'navigated', ok: message.ok, ...(message.id === undefined ? {} : { id: message.id }), ...(place ? { place } : {}) };
        }
        case 'log':
            if (typeof message.message !== 'string') return null;
            return { type: 'log', level: message.level === 'warn' ? 'warn' : 'error', message: message.message.slice(0, MAX_ERROR_LENGTH) };
        case 'error':
        case 'renderFailed':
            if (typeof message.message !== 'string') return null;
            return { type: message.type, message: message.message.slice(0, MAX_ERROR_LENGTH) };
        default:
            return null;
    }
}
