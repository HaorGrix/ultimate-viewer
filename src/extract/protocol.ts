import type { DescribeOutcome, ExtractKind, ExtractLimits, ExtractOutcome, Selector } from './types';
import { validateSelector } from './runner';

/** Messages between the extension host and an extraction worker. Both sides validate every message they receive. */

export interface WorkerRequest {
    id: number;
    op: 'extract' | 'describe';
    /** A file path the worker reads itself (preferred: no copy through the message channel), or the bytes. */
    path?: string;
    bytes?: Uint8Array;
    name?: string;
    kind?: ExtractKind;
    selector: Selector;
    limits: Partial<ExtractLimits>;
    includeComments: boolean;
    libDir?: string;
}

export type WorkerResponse =
    | { id: number; outcome: ExtractOutcome | DescribeOutcome }
    | { id: number; fatal: string };

const LIMIT_KEYS: readonly string[] = ['maxFileBytes', 'maxCharacters', 'maxPages', 'maxSheets', 'maxRowsPerSheet', 'maxColumns', 'maxSlides', 'maxEntries', 'maxTableRows', 'timeoutMs', 'maxUncompressedBytes', 'maxEntryBytes', 'maxCompressionRatio', 'maxDepth'];

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Returns the request when it is well-formed, otherwise a string explaining why not. */
export function parseRequest(raw: unknown): WorkerRequest | string {
    if (!isRecord(raw)) return 'The request is not an object.';
    if (!Number.isSafeInteger(raw.id)) return 'The request id is not an integer.';
    if (raw.op !== 'extract' && raw.op !== 'describe') return 'The request operation is unknown.';
    if (raw.path !== undefined && typeof raw.path !== 'string') return 'The path must be a string.';
    if (raw.bytes !== undefined && !(raw.bytes instanceof Uint8Array)) return 'The bytes must be a Uint8Array.';
    if ((raw.path === undefined) === (raw.bytes === undefined)) return 'Exactly one of path and bytes is required.';
    if (raw.name !== undefined && typeof raw.name !== 'string') return 'The name must be a string.';
    if (raw.kind !== undefined && typeof raw.kind !== 'string') return 'The kind must be a string.';
    if (typeof raw.includeComments !== 'boolean') return 'includeComments must be a boolean.';
    if (raw.libDir !== undefined && typeof raw.libDir !== 'string') return 'libDir must be a string.';
    if (!isRecord(raw.limits)) return 'limits must be an object.';
    for (const [k, v] of Object.entries(raw.limits)) if (!LIMIT_KEYS.includes(k) || typeof v !== 'number') return `Invalid limit "${k}".`;
    const selectorError = validateSelector(raw.selector ?? {});
    if (selectorError) return selectorError;
    return {
        id: raw.id as number, op: raw.op, path: raw.path as string | undefined, bytes: raw.bytes as Uint8Array | undefined, name: raw.name as string | undefined,
        kind: raw.kind as ExtractKind | undefined, selector: (raw.selector ?? {}) as Selector, limits: raw.limits as Partial<ExtractLimits>, includeComments: raw.includeComments, libDir: raw.libDir as string | undefined,
    };
}

/** Returns the response when it is well-formed, otherwise a string explaining why not. */
export function parseResponse(raw: unknown): WorkerResponse | string {
    if (!isRecord(raw) || !Number.isSafeInteger(raw.id)) return 'The response is not an object with an integer id.';
    if (typeof raw.fatal === 'string') return { id: raw.id as number, fatal: raw.fatal };
    const o = raw.outcome;
    if (!isRecord(o) || typeof o.ok !== 'boolean') return 'The response has no outcome.';
    if (o.ok) {
        if (typeof o.kind !== 'string' || typeof o.name !== 'string' || typeof o.bytes !== 'number' || !isRecord(o.metadata) || !isRecord(o.structure) || !Array.isArray(o.warnings)) return 'The success outcome is malformed.';
        if ('text' in o && typeof o.text !== 'string') return 'The outcome text is not a string.';
    } else if (!isRecord(o.error) || typeof o.error.code !== 'string' || typeof o.error.message !== 'string') return 'The failure outcome is malformed.';
    return { id: raw.id as number, outcome: o as unknown as ExtractOutcome };
}
