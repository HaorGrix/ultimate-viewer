import { toExtractError, ExtractFault } from './errors';
import { Ctx, TextSink } from './context';
import { countLines, sliceLines } from './bytes';
import { detectKind } from './detect';
import { resolveLimits } from './limits';
import { resolveLibDir } from './libs';
import { EXTRACTORS, SELECTOR_SUPPORT } from './registry';
import type { DescribeOutcome, ExtractKind, ExtractOptions, ExtractOutcome, Selector } from './types';

export type Mode = 'extract' | 'describe';

const LINES_SELECTOR_CAP_FACTOR = 10;
const LINES_SELECTOR_CAP_MAX = 5_000_000;

function validRange(r: unknown): r is [number, number] {
    return Array.isArray(r) && r.length === 2 && r.every((n) => Number.isInteger(n) && n >= 1) && (r[0] as number) <= (r[1] as number);
}

/** Checks a selector from an untrusted caller (an agent). Returns an error message, or undefined when valid. */
export function validateSelector(sel: unknown): string | undefined {
    if (sel === undefined) return undefined;
    if (typeof sel !== 'object' || sel === null || Array.isArray(sel)) return 'The selector must be an object.';
    const s = sel as Record<string, unknown>;
    const known = ['pages', 'sheet', 'range', 'slides', 'entry', 'table', 'rows', 'lines'];
    for (const k of Object.keys(s)) if (!known.includes(k)) return `Unknown selector field "${k}".`;
    for (const k of ['pages', 'slides', 'rows', 'lines']) if (s[k] !== undefined && !validRange(s[k])) return `"${k}" must be [from, to] with whole numbers starting at 1 and from <= to.`;
    if (s.sheet !== undefined && typeof s.sheet !== 'string' && !(Number.isInteger(s.sheet) && (s.sheet as number) >= 0)) return '"sheet" must be a name or a zero-based index.';
    if (s.range !== undefined && typeof s.range !== 'string') return '"range" must be an A1-style string.';
    if (s.entry !== undefined && (typeof s.entry !== 'string' || s.entry.length > 4096)) return '"entry" must be a string.';
    if (s.table !== undefined && !(Number.isInteger(s.table) && (s.table as number) >= 0)) return '"table" must be a zero-based index.';
    return undefined;
}

/** Runs one extraction in the current thread. Never throws: every problem becomes a typed failure. */
export async function runExtraction(bytes: Uint8Array, name: string, options: ExtractOptions, selector: Selector, mode: Mode): Promise<ExtractOutcome | DescribeOutcome> {
    if (options.signal?.aborted) return { ok: false, error: { code: 'cancelled', message: 'The extraction was cancelled.' } };
    const limits = resolveLimits(options.limits);
    const selectorError = validateSelector(selector);
    if (selectorError) return { ok: false, error: { code: 'invalid-argument', message: selectorError } };
    if (bytes.length > limits.maxFileBytes) {
        return { ok: false, error: { code: 'too-large', message: `The file is ${bytes.length} bytes, above the limit of ${limits.maxFileBytes} bytes.` } };
    }
    const kind: ExtractKind = detectKind(name, bytes, options.kind);
    const wantsLines = mode === 'extract' && selector.lines !== undefined && !['text', 'markdown', 'code', 'json', 'yaml', 'xml'].includes(kind);
    const sink = new TextSink(wantsLines ? Math.min(limits.maxCharacters * LINES_SELECTOR_CAP_FACTOR, LINES_SELECTOR_CAP_MAX) : limits.maxCharacters);
    let ctx: Ctx | undefined;
    let timer: NodeJS.Timeout | undefined;
    try {
        ctx = new Ctx(name, kind, bytes, limits, sink, selector, options.includeComments !== false, resolveLibDir(options.libDir), Date.now() + limits.timeoutMs, options.signal);
        const ignored = (Object.keys(selector) as (keyof Selector)[]).filter((k) => k !== 'lines' && !SELECTOR_SUPPORT[kind].includes(k));
        if (ignored.length) ctx.warn(`The ${kind} format ignores these selector fields: ${ignored.join(', ')}.`);
        const extractor = EXTRACTORS[kind];
        const work = mode === 'describe' ? extractor.describe(ctx) : extractor.read(ctx);
        const timeout = new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new ExtractFault('timeout', `The extraction passed its ${Math.round(limits.timeoutMs / 1000)} second limit.`)), limits.timeoutMs + 250);
        });
        await Promise.race([work, timeout]);
    } catch (e) {
        const error = toExtractError(e);
        const partial = ctx !== undefined && mode === 'extract' && sink.length > 0 && (error.code === 'timeout');
        if (!partial) return { ok: false, error };
        ctx?.more(`${error.message} The text read so far is returned.`);
    } finally {
        if (timer) clearTimeout(timer);
    }
    const c = ctx as Ctx;
    if (mode === 'describe') {
        return { ok: true, kind, name, bytes: bytes.length, metadata: c.metadata, structure: c.structure, warnings: c.warnings, limits };
    }
    let text = sink.toString();
    let truncated = sink.truncated || c.partial;
    if (wantsLines && selector.lines) {
        text = sliceLines(text, selector.lines[0], selector.lines[1]);
        c.structure.lines = c.structure.lines ?? countLines(sink.toString());
        if (text.length > limits.maxCharacters) { text = text.slice(0, limits.maxCharacters); truncated = true; }
        if (sink.truncated) c.warn('The text was longer than the line-selection window; later lines may be unreachable. Use a format-specific selector instead.');
    }
    if (sink.truncated) c.warn(`The output was cut at ${limits.maxCharacters} characters. Read the rest in pieces with a selector.`);
    return { ok: true, kind, name, bytes: bytes.length, metadata: c.metadata, structure: c.structure, text, truncated, limits, warnings: c.warnings, coverage: c.coverage() };
}
