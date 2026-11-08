import { detectKind } from '../extract/detect';
import type { DescribeOutcome, ExtractKind, ExtractOutcome } from '../extract/types';
import { compareBytes, compareOpaque } from './binaryDiff';
import { compareGrids } from './gridDiff';
import { parseDelimited, parseExtractedSheets } from './gridParse';
import { compareImages } from './imageInfo';
import { compareJson, parseJson } from './jsonDiff';
import { decodeText, looksBinary } from './lineDiff';
import { type ArchiveEntry, compareEntries } from './listDiff';
import { compareSqlite, parseSchemaText } from './sqliteDiff';
import { compareText } from './textDiff';
import { type ChangeSummary, emptySummary } from './types';
import { compareUnits, splitUnits } from './unitDiff';

/** How a comparison reaches the document extraction core. The host uses the worker service, tests use the in-thread functions. */
export interface ExtractPort {
    text(bytes: Uint8Array, name: string, kind: ExtractKind): Promise<ExtractOutcome>;
    describe(bytes: Uint8Array, name: string, kind: ExtractKind): Promise<DescribeOutcome>;
}

export interface CompareInput {
    readonly name: string;
    readonly before: Uint8Array;
    readonly after: Uint8Array;
    /** The person is looking at the file in the hex view: compare bytes whatever the file is. */
    readonly hex?: boolean;
    readonly labelBefore?: string;
    readonly labelAfter?: string;
}

/** Binary files up to this size without a better engine are compared byte by byte; larger ones by size and hash. */
export const MAX_BYTE_COMPARE = 16 * 1024 * 1024;

const TEXT_KINDS: ReadonlySet<ExtractKind> = new Set(['markdown', 'text', 'code', 'yaml', 'xml', 'html', 'drawio', 'ipynb']);
const PARAGRAPH_KINDS: ReadonlySet<ExtractKind> = new Set(['docx', 'doc', 'rtf', 'odt', 'epub', 'eml']);
const SHEET_KINDS: ReadonlySet<ExtractKind> = new Set(['xlsx', 'xls', 'ods']);
const ARCHIVE_KINDS: ReadonlySet<ExtractKind> = new Set(['zip', 'tar', 'gz', '7z']);

/** Extraction limits used for a comparison: the text may be long, the time stays bounded by the service. */
export const REVIEW_EXTRACT_LIMITS = { maxCharacters: 2_000_000, maxRowsPerSheet: 200_000 } as const;

function failed(engine: string, input: CompareInput, message: string, status: 'failed' | 'unsupported' = 'failed'): ChangeSummary {
    return { ...emptySummary(engine, input.before.length, input.after.length, status), message };
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};

/** Compares two versions of one file with the engine that suits its type. Never throws: problems come back as a summary. */
export async function compareContent(input: CompareInput, port: ExtractPort): Promise<ChangeSummary> {
    const { before, after } = input;
    if (sameBytes(before, after)) return emptySummary('identical', before.length, after.length);
    try {
        return await choose(input, port);
    } catch (error) {
        return failed('error', input, error instanceof Error ? error.message : String(error));
    }
}

async function choose(input: CompareInput, port: ExtractPort): Promise<ChangeSummary> {
    const { before, after, name } = input;
    if (input.hex) return bytesOrOpaque(before, after);
    const kind = detectKind(name, after);
    const sizes = { sizeBefore: before.length, sizeAfter: after.length };
    const names = { nameBefore: input.labelBefore ?? `a/${name}`, nameAfter: input.labelAfter ?? `b/${name}` };

    if (TEXT_KINDS.has(kind) || kind === 'json') {
        if (looksBinary(before) || looksBinary(after)) return bytesOrOpaque(before, after);
        const a = decodeText(before);
        const b = decodeText(after);
        const lines = compareText(a, b, { ...sizes, ...names });
        if (kind === 'json') return structural(a, b, lines, sizes);
        return lines;
    }
    if (kind === 'csv' || kind === 'tsv') {
        if (looksBinary(before) || looksBinary(after)) return bytesOrOpaque(before, after);
        const delimiter = kind === 'tsv' ? '\t' : ',';
        const left = parseDelimited(decodeText(before), delimiter);
        const right = parseDelimited(decodeText(after), delimiter);
        if (!left.ok || !right.ok) {
            const cap = !left.ok ? left : !right.ok ? right : null;
            return { ...emptySummary('cells', before.length, after.length, 'too-large'), message: 'Too large to compare.', cap: cap?.cap, capUnit: cap?.capUnit };
        }
        return compareGrids([{ name: '', rows: left.rows }], [{ name: '', rows: right.rows }], { ...sizes, single: true });
    }
    if (SHEET_KINDS.has(kind)) {
        const [x, y] = await Promise.all([port.text(before, name, kind), port.text(after, name, kind)]);
        if (!x.ok) return failed('cells', input, x.error.message);
        if (!y.ok) return failed('cells', input, y.error.message);
        const left = parseExtractedSheets(x.text);
        const right = parseExtractedSheets(y.text);
        if (left.capped || right.capped) return { ...emptySummary('cells', before.length, after.length, 'too-large'), message: 'Too large to compare.', cap: 200_000, capUnit: 'rows' };
        return compareGrids(left.sheets, right.sheets, { ...sizes, partial: x.truncated || y.truncated });
    }
    if (PARAGRAPH_KINDS.has(kind)) {
        const [x, y] = await Promise.all([port.text(before, name, kind), port.text(after, name, kind)]);
        if (!x.ok) return failed('paragraphs', input, x.error.message);
        if (!y.ok) return failed('paragraphs', input, y.error.message);
        return compareText(x.text, y.text, { ...sizes, ...names, area: 'paragraphs', engine: 'paragraphs', partial: x.truncated || y.truncated });
    }
    if (kind === 'pdf' || kind === 'pptx' || kind === 'odp') {
        const noun = kind === 'pdf' ? 'page' : 'slide';
        const [x, y] = await Promise.all([port.text(before, name, kind), port.text(after, name, kind)]);
        if (!x.ok) return failed(noun === 'page' ? 'pages' : 'slides', input, x.error.message);
        if (!y.ok) return failed(noun === 'page' ? 'pages' : 'slides', input, y.error.message);
        return compareUnits(splitUnits(x.text, noun), splitUnits(y.text, noun), { noun, ...sizes, ...names, partial: x.truncated || y.truncated }, x.text, y.text);
    }
    if (ARCHIVE_KINDS.has(kind)) {
        const [x, y] = await Promise.all([port.describe(before, name, kind), port.describe(after, name, kind)]);
        if (!x.ok) return failed('entries', input, x.error.message);
        if (!y.ok) return failed('entries', input, y.error.message);
        const list = (entries: DescribeOutcomeEntries): ArchiveEntry[] => (entries ?? []).filter((e) => !e.directory).map((e) => ({ name: e.name, size: e.size, directory: false }));
        return compareEntries(list(x.structure.entries), list(y.structure.entries), sizes);
    }
    if (kind === 'sqlite') return sqlite(input, port);
    if (kind === 'image') return compareImages(before, after);
    return bytesOrOpaque(before, after);
}

type DescribeOutcomeEntries = { name: string; size: number; directory: boolean }[] | undefined;

async function sqlite(input: CompareInput, port: ExtractPort): Promise<ChangeSummary> {
    const { before, after, name } = input;
    const [xt, yt, xd, yd] = await Promise.all([
        port.text(before, name, 'sqlite'), port.text(after, name, 'sqlite'),
        port.describe(before, name, 'sqlite'), port.describe(after, name, 'sqlite'),
    ]);
    const bad = [xt, yt, xd, yd].find((r) => !r.ok);
    if (bad && !bad.ok) return failed('sqlite', input, bad.error.message);
    if (!xt.ok || !yt.ok || !xd.ok || !yd.ok) return failed('sqlite', input, 'The database could not be read.');
    const facts = (text: string, d: { structure: { tables?: { name: string; rows: number }[] } }) => ({
        schema: parseSchemaText(text),
        tables: (d.structure.tables ?? []).map((t) => ({ name: t.name, rows: t.rows })),
    });
    return compareSqlite(facts(xt.text, xd), facts(yt.text, yd), before.length, after.length);
}

function structural(a: string, b: string, lines: ChangeSummary, sizes: { sizeBefore: number; sizeAfter: number }): ChangeSummary {
    const left = parseJson(a);
    const right = parseJson(b);
    if (!left.ok || !right.ok) return lines;
    const keys = compareJson(left.value, right.value, sizes.sizeBefore, sizes.sizeAfter);
    if (!keys || keys.status !== 'changed') return lines;
    return {
        ...keys,
        groups: [...keys.groups, ...(lines.status === 'changed' ? lines.groups : [])],
        ...(lines.unified ? { unified: lines.unified } : {}),
    };
}

async function bytesOrOpaque(before: Uint8Array, after: Uint8Array): Promise<ChangeSummary> {
    if (before.length <= MAX_BYTE_COMPARE && after.length <= MAX_BYTE_COMPARE) return compareBytes(before, after);
    return compareOpaque(before, after);
}
