import { loadInput } from './input';
import { resolveLimits } from './limits';
import { runExtraction } from './runner';
import type { DescribeOutcome, ExtractOptions, ExtractOutcome, Selector } from './types';

export * from './types';
export { DEFAULT_LIMITS, limitsFromSettings, resolveLimits } from './limits';
export { untrusted, untrustedHeader, untrustedPlain, UNTRUSTED_FOOTER } from './untrusted';
export { validateSelector } from './runner';
export { ExtractService, type CallOptions, type ExtractServiceOptions, type ExtractSettingsSnapshot } from './service';

type Input = Uint8Array | string;

async function resolve(input: Input, options: ExtractOptions): Promise<{ bytes: Uint8Array; name: string } | { failure: ExtractOutcome }> {
    if (typeof input !== 'string') return { bytes: input, name: options.name ?? 'document' };
    const loaded = await loadInput(input, resolveLimits(options.limits).maxFileBytes);
    if (!loaded.ok) return { failure: loaded };
    return { bytes: loaded.bytes, name: options.name ?? loaded.name };
}

/**
 * Extracts the text of a document in the current thread. For anything that may be large or hostile prefer
 * `ExtractService`, which runs this in a worker with a hard timeout.
 * Never throws: failures are returned as `{ ok: false, error: { code, message } }`.
 */
export async function extract(input: Input, options: ExtractOptions & { selector?: Selector } = {}): Promise<ExtractOutcome> {
    const r = await resolve(input, options);
    if ('failure' in r) return r.failure;
    return (await runExtraction(r.bytes, r.name, options, options.selector ?? {}, 'extract')) as ExtractOutcome;
}

/** Cheap structure only: page count, sheets with sizes, slide count, entries, tables, outline. No body text. */
export async function describe(input: Input, options: ExtractOptions = {}): Promise<DescribeOutcome> {
    const r = await resolve(input, options);
    if ('failure' in r) return r.failure as DescribeOutcome;
    return (await runExtraction(r.bytes, r.name, options, {}, 'describe')) as DescribeOutcome;
}

/** Reads one piece of a document: a page range, sheet or cell range, slide range, entry, table or line range. */
export async function readPart(input: Input, selector: Selector, options: ExtractOptions = {}): Promise<ExtractOutcome> {
    return extract(input, { ...options, selector });
}
