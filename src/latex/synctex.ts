import { gunzipSync } from 'node:zlib';
import { normalize } from 'node:path';

/** A box SyncTeX recorded: the page it is on, the source file and line that made it, and where it sits (PDF points from the top-left). */
export interface SyncBox {
    readonly page: number;
    readonly tag: number;
    readonly line: number;
    readonly x: number;
    /** Baseline, measured down from the top of the page. */
    readonly y: number;
    readonly w: number;
    readonly h: number;
    readonly d: number;
}

export interface SyncIndex {
    readonly inputs: ReadonlyMap<number, string>;
    readonly boxes: readonly SyncBox[];
}

/** Largest SyncTeX file read, so a corrupt or hostile file cannot use all memory. */
const MAX_BYTES = 200 * 1024 * 1024;

export function readSyncTexFile(bytes: Uint8Array): SyncIndex {
    const isGzip = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const raw = isGzip ? gunzipSync(bytes, { maxOutputLength: MAX_BYTES }) : Buffer.from(bytes);
    if (raw.length > MAX_BYTES) throw new Error('The SyncTeX file is too large.');
    return parseSyncTex(raw.toString('utf8'));
}

/** Parses the SyncTeX text format: an "Input:n:path" table, then "{page" sheets holding nested boxes. Unknown lines are skipped. */
export function parseSyncTex(text: string): SyncIndex {
    const inputs = new Map<number, string>();
    const boxes: SyncBox[] = [];
    let unit = 1;
    let magnification = 1000;
    let xOffset = 0;
    let yOffset = 0;
    let page = 0;
    let inContent = false;
    const scale = (): number => (unit * (magnification / 1000) / 65536) * (72 / 72.27);
    for (const line of text.split('\n')) {
        if (!inContent) {
            if (line.startsWith('Input:')) {
                const m = /^Input:(\d+):(.*)$/.exec(line);
                if (m && m[2]) inputs.set(Number(m[1]), m[2]);
            } else if (line.startsWith('Unit:')) unit = Number(line.slice(5)) || 1;
            else if (line.startsWith('Magnification:')) magnification = Number(line.slice(14)) || 1000;
            else if (line.startsWith('X Offset:')) xOffset = Number(line.slice(9)) || 0;
            else if (line.startsWith('Y Offset:')) yOffset = Number(line.slice(9)) || 0;
            else if (line.startsWith('Content:')) inContent = true;
            continue;
        }
        const c = line.charCodeAt(0);
        if (c === 0x7b) { page = Number(line.slice(1)) || page + 1; continue; }
        if (c === 0x50 && line.startsWith('Postamble')) break;
        // ( = horizontal box with content, h = empty horizontal box. Vertical boxes ([ and v) are containers only.
        if (c !== 0x28 && c !== 0x68) continue;
        const m = /^[(h](\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+):(-?\d+),(-?\d+),(-?\d+)/.exec(line);
        if (!m) continue;
        const k = scale();
        boxes.push({
            page, tag: Number(m[1]), line: Number(m[2]),
            x: Number(m[3]) * k + xOffset * k, y: Number(m[4]) * k + yOffset * k,
            w: Number(m[5]) * k, h: Number(m[6]) * k, d: Number(m[7]) * k,
        });
    }
    return { inputs, boxes };
}

function endsAtBoundary(long: string, short: string): boolean {
    return long.endsWith(short) && (short.startsWith('/') || long[long.length - short.length - 1] === '/');
}

function sameFile(a: string, b: string): boolean {
    const x = normalize(a).replace(/\\/g, '/');
    const y = normalize(b).replace(/\\/g, '/');
    return x === y || endsAtBoundary(x, y) || endsAtBoundary(y, x);
}

export interface ForwardResult { readonly page: number; readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** Where a source line landed in the PDF: the first page with a box from that line, and the box spanning that line there. */
export function forwardSearch(index: SyncIndex, file: string, line: number): ForwardResult | undefined {
    const tags = new Set([...index.inputs].filter(([, path]) => sameFile(path, file)).map(([tag]) => tag));
    if (tags.size === 0) return undefined;
    const mine = index.boxes.filter((b) => tags.has(b.tag) && b.line > 0 && b.w > 0);
    if (mine.length === 0) return undefined;
    const exact = mine.filter((b) => b.line === line);
    const wanted = exact.length > 0 ? exact : nearest(mine, line);
    const first = wanted[0];
    const onPage = wanted.filter((b) => b.page === first.page);
    let left = Infinity; let right = -Infinity; let top = Infinity; let bottom = -Infinity;
    for (const b of onPage) {
        left = Math.min(left, b.x); right = Math.max(right, b.x + b.w);
        top = Math.min(top, b.y - b.h); bottom = Math.max(bottom, b.y + b.d);
    }
    return { page: first.page, x: left, y: top, w: right - left, h: Math.max(bottom - top, 1) };
}

function nearest(boxes: readonly SyncBox[], line: number): SyncBox[] {
    let best = Infinity;
    for (const b of boxes) best = Math.min(best, Math.abs(b.line - line));
    const lines = new Set(boxes.filter((b) => Math.abs(b.line - line) === best).map((b) => b.line));
    let chosen = Infinity;
    for (const l of lines) chosen = Math.min(chosen, l);
    return boxes.filter((b) => b.line === chosen);
}

export interface InverseResult { readonly file: string; readonly line: number }

/** The source file and line behind a point on a PDF page (points from the top-left). */
export function inverseSearch(index: SyncIndex, page: number, x: number, y: number): InverseResult | undefined {
    let best: SyncBox | undefined;
    let bestArea = Infinity;
    for (const b of index.boxes) {
        if (b.page !== page || b.line <= 0 || b.w <= 0) continue;
        const top = b.y - b.h;
        const bottom = b.y + b.d;
        if (x < b.x || x > b.x + b.w || y < top || y > bottom) continue;
        const area = b.w * Math.max(bottom - top, 0.01);
        if (area < bestArea) { best = b; bestArea = area; }
    }
    if (!best) best = closest(index.boxes, page, x, y);
    const file = best ? index.inputs.get(best.tag) : undefined;
    return best && file ? { file, line: best.line } : undefined;
}

function closest(boxes: readonly SyncBox[], page: number, x: number, y: number): SyncBox | undefined {
    let best: SyncBox | undefined;
    let bestDistance = Infinity;
    for (const b of boxes) {
        if (b.page !== page || b.line <= 0 || b.w <= 0) continue;
        const dx = x < b.x ? b.x - x : x > b.x + b.w ? x - (b.x + b.w) : 0;
        const top = b.y - b.h;
        const bottom = b.y + b.d;
        const dy = y < top ? top - y : y > bottom ? y - bottom : 0;
        const distance = dx * dx + dy * dy * 4;
        if (distance < bestDistance) { best = b; bestDistance = distance; }
    }
    return best;
}
