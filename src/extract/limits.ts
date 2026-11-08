import type { ExtractLimits } from './types';

const MIB = 1024 * 1024;

export const DEFAULT_LIMITS: Readonly<ExtractLimits> = Object.freeze({
    maxFileBytes: 100 * MIB,
    maxCharacters: 400_000,
    maxPages: 2000,
    maxSheets: 100,
    maxRowsPerSheet: 100_000,
    maxColumns: 500,
    maxSlides: 1000,
    maxEntries: 10_000,
    maxTableRows: 10_000,
    timeoutMs: 30_000,
    maxUncompressedBytes: 1024 * MIB,
    maxEntryBytes: 64 * MIB,
    maxCompressionRatio: 1000,
    maxDepth: 128,
});

/** Hard ceilings: no caller or setting can raise a limit above these. */
const CEILING: Readonly<ExtractLimits> = Object.freeze({
    maxFileBytes: 1024 * MIB,
    maxCharacters: 5_000_000,
    maxPages: 20_000,
    maxSheets: 1000,
    maxRowsPerSheet: 1_000_000,
    maxColumns: 5000,
    maxSlides: 10_000,
    maxEntries: 100_000,
    maxTableRows: 100_000,
    timeoutMs: 300_000,
    maxUncompressedBytes: 4096 * MIB,
    maxEntryBytes: 256 * MIB,
    maxCompressionRatio: 10_000,
    maxDepth: 512,
});

/** Merges caller limits over the defaults, keeping every value a positive integer no larger than its ceiling. */
export function resolveLimits(partial?: Partial<ExtractLimits>): ExtractLimits {
    const out: ExtractLimits = { ...DEFAULT_LIMITS };
    if (!partial) return out;
    for (const key of Object.keys(DEFAULT_LIMITS) as (keyof ExtractLimits)[]) {
        const value = partial[key];
        if (value === undefined) continue;
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) continue;
        out[key] = Math.min(Math.floor(value), CEILING[key]);
    }
    return out;
}

export interface RawExtractSettings {
    maxCharacters?: unknown;
    timeoutSeconds?: unknown;
    includeComments?: unknown;
}

/** Converts the three `ultimateViewer.extract.*` settings into limits and options. Invalid values fall back to the defaults. */
export function limitsFromSettings(raw: RawExtractSettings): { limits: ExtractLimits; includeComments: boolean } {
    const chars = typeof raw.maxCharacters === 'number' ? raw.maxCharacters : DEFAULT_LIMITS.maxCharacters;
    const seconds = typeof raw.timeoutSeconds === 'number' ? raw.timeoutSeconds : DEFAULT_LIMITS.timeoutMs / 1000;
    return {
        limits: resolveLimits({ maxCharacters: chars, timeoutMs: seconds * 1000 }),
        includeComments: typeof raw.includeComments === 'boolean' ? raw.includeComments : true,
    };
}
