/**
 * Bounded line diff (Myers, iterative). No recursion, and three hard limits so that no input, however hostile,
 * can take unbounded time or memory: a line count limit, an edit-distance limit (memory grows with its square)
 * and a step limit. When a limit is hit the result says so; it never returns a wrong or partial diff.
 */

export interface DiffLimits {
    /** Most lines either side may have. */
    readonly maxLines: number;
    /** Largest number of added plus removed lines the search will look for. */
    readonly maxEdits: number;
    /** Most inner-loop steps. */
    readonly maxSteps: number;
}

export const DEFAULT_LINE_LIMITS: DiffLimits = { maxLines: 200_000, maxEdits: 2_000, maxSteps: 20_000_000 };

/** Replace `a[aStart, aEnd)` with `b[bStart, bEnd)`. Either range may be empty (a pure insertion or removal). */
export interface Edit {
    readonly aStart: number;
    readonly aEnd: number;
    readonly bStart: number;
    readonly bEnd: number;
}

export type DiffResult =
    | { readonly ok: true; readonly edits: readonly Edit[]; readonly added: number; readonly removed: number }
    | { readonly ok: false; readonly reason: 'too-large'; readonly cap: number; readonly capUnit: 'lines' | 'edits' | 'steps' };

function tooLarge(cap: number, capUnit: 'lines' | 'edits' | 'steps'): DiffResult {
    return { ok: false, reason: 'too-large', cap, capUnit };
}

/** Differences between two sequences of strings. */
export function diffSequences(a: readonly string[], b: readonly string[], limits: DiffLimits = DEFAULT_LINE_LIMITS): DiffResult {
    if (a.length > limits.maxLines || b.length > limits.maxLines) return tooLarge(limits.maxLines, 'lines');
    let prefix = 0;
    const shortest = Math.min(a.length, b.length);
    while (prefix < shortest && a[prefix] === b[prefix]) prefix++;
    let suffix = 0;
    while (suffix < shortest - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
    const n = a.length - prefix - suffix;
    const m = b.length - prefix - suffix;
    if (n === 0 && m === 0) return { ok: true, edits: [], added: 0, removed: 0 };
    if (n === 0 || m === 0) {
        return { ok: true, edits: [{ aStart: prefix, aEnd: prefix + n, bStart: prefix, bEnd: prefix + m }], added: m, removed: n };
    }

    const max = Math.min(n + m, limits.maxEdits);
    const offset = max + 1;
    const v = new Int32Array(2 * max + 3);
    const trace: Int32Array[] = [];
    let steps = 0;
    let found = -1;
    for (let d = 0; d <= max && found < 0; d++) {
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
            let y = x - k;
            const snakeStart = x;
            while (x < n && y < m && a[prefix + x] === b[prefix + y]) {
                x++;
                y++;
            }
            steps += 1 + (x - snakeStart);
            if (steps > limits.maxSteps) return tooLarge(limits.maxSteps, 'steps');
            v[offset + k] = x;
            if (x >= n && y >= m) {
                found = d;
                break;
            }
        }
        trace.push(v.slice(offset - d, offset + d + 1));
    }
    if (found < 0) return tooLarge(limits.maxEdits, 'edits');

    const removedA = new Uint8Array(n);
    const addedB = new Uint8Array(m);
    let x = n;
    let y = m;
    for (let d = found; d > 0; d--) {
        const prev = trace[d - 1];
        const at = (kk: number): number => prev[kk + d - 1];
        const k = x - y;
        const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
        const prevX = at(prevK);
        const prevY = prevX - prevK;
        while (x > prevX && y > prevY) {
            x--;
            y--;
        }
        if (x === prevX) addedB[prevY] = 1;
        else removedA[prevX] = 1;
        x = prevX;
        y = prevY;
    }

    const edits: Edit[] = [];
    let added = 0;
    let removed = 0;
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
        const i0 = i;
        const j0 = j;
        while (i < n && removedA[i]) i++;
        while (j < m && addedB[j]) j++;
        if (i > i0 || j > j0) {
            edits.push({ aStart: prefix + i0, aEnd: prefix + i, bStart: prefix + j0, bEnd: prefix + j });
            removed += i - i0;
            added += j - j0;
        } else {
            i++;
            j++;
        }
    }
    return { ok: true, edits, added, removed };
}

/** Splits text into lines on LF, CRLF or CR. A final line break does not start an empty line. */
export function splitLines(text: string): string[] {
    if (text === '') return [];
    const lines = text.split(/\r\n|\n|\r/);
    if (lines[lines.length - 1] === '') lines.pop();
    return lines;
}

/** True when the bytes are not text: a NUL byte in the first 8 KB (UTF-16 with a byte order mark is text). */
export function looksBinary(bytes: Uint8Array): boolean {
    if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) return false;
    const end = Math.min(bytes.length, 8192);
    for (let i = 0; i < end; i++) if (bytes[i] === 0) return true;
    return false;
}

/** Decodes UTF-8 or UTF-16 (with a byte order mark) to text. Invalid sequences become U+FFFD. */
export function decodeText(bytes: Uint8Array): string {
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    return new TextDecoder('utf-8').decode(bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes);
}

export interface UnifiedOptions {
    readonly nameBefore: string;
    readonly nameAfter: string;
    readonly context?: number;
    /** The text stops here with a closing note, so a huge diff stays small. */
    readonly maxChars: number;
}

/** A unified diff in the form `git diff` prints. Stops, with a note, after `maxChars` characters. */
export function unifiedDiff(a: readonly string[], b: readonly string[], edits: readonly Edit[], options: UnifiedOptions): string {
    if (edits.length === 0) return '';
    const context = options.context ?? 3;
    const out: string[] = [`--- ${options.nameBefore}`, `+++ ${options.nameAfter}`];
    let size = out[0].length + out[1].length + 2;
    let g = 0;
    while (g < edits.length) {
        let last = g;
        while (last + 1 < edits.length && edits[last + 1].aStart - edits[last].aEnd <= context * 2) last++;
        const first = edits[g];
        const tail = edits[last];
        const aFrom = Math.max(0, first.aStart - context);
        const bFrom = first.bStart - (first.aStart - aFrom);
        const aTo = Math.min(a.length, tail.aEnd + context);
        const lines: string[] = [];
        let ai = aFrom;
        let bi = bFrom;
        for (let e = g; e <= last; e++) {
            const edit = edits[e];
            while (ai < edit.aStart) {
                lines.push(` ${a[ai++]}`);
                bi++;
            }
            for (; ai < edit.aEnd; ai++) lines.push(`-${a[ai]}`);
            for (; bi < edit.bEnd; bi++) lines.push(`+${b[bi]}`);
        }
        while (ai < aTo) {
            lines.push(` ${a[ai++]}`);
            bi++;
        }
        const header = `@@ -${aTo - aFrom === 0 ? aFrom : aFrom + 1},${aTo - aFrom} +${bi - bFrom === 0 ? bFrom : bFrom + 1},${bi - bFrom} @@`;
        const block = [header, ...lines];
        const length = block.reduce((sum, line) => sum + line.length + 1, 0);
        if (size + length > options.maxChars) {
            out.push('\\ The rest of the diff is not shown (size limit).');
            break;
        }
        size += length;
        out.push(...block);
        g = last + 1;
    }
    return `${out.join('\n')}\n`;
}
