import { CAPS, type ChangeItem, type ChangeSummary, emptySummary } from './types';

export interface ByteLimits {
    /** Bytes compared; a longer file is compared up to here and the result says it is partial. */
    readonly maxScan: number;
    readonly maxRanges: number;
    /** Changes closer than this many bytes are shown as one range. */
    readonly mergeGap: number;
}

export const DEFAULT_BYTE_LIMITS: ByteLimits = { maxScan: 64 * 1024 * 1024, maxRanges: 100_000, mergeGap: 8 };

const hex = (bytes: Uint8Array, from: number, length: number): string =>
    Array.from(bytes.subarray(from, from + Math.min(length, 16)), (b) => b.toString(16).padStart(2, '0')).join(' ') + (length > 16 ? ' ...' : '');

const offsetLabel = (n: number): string => `0x${n.toString(16).padStart(8, '0')}`;

/** Byte ranges that differ, with a short hex sample of each side. Reads each file once, no copies. */
export function compareBytes(before: Uint8Array, after: Uint8Array, limits: ByteLimits = DEFAULT_BYTE_LIMITS): ChangeSummary {
    const common = Math.min(before.length, after.length);
    const scan = Math.min(common, limits.maxScan);
    const ranges: { start: number; end: number }[] = [];
    let open = -1;
    let lastDiff = -1;
    let tooMany = false;
    for (let i = 0; i < scan; i++) {
        if (before[i] !== after[i]) {
            if (open < 0) open = i;
            lastDiff = i;
        } else if (open >= 0 && i - lastDiff > limits.mergeGap) {
            ranges.push({ start: open, end: lastDiff + 1 });
            open = -1;
            if (ranges.length > limits.maxRanges) {
                tooMany = true;
                break;
            }
        }
    }
    if (open >= 0 && !tooMany) ranges.push({ start: open, end: lastDiff + 1 });
    if (tooMany) {
        return { ...emptySummary('bytes', before.length, after.length, 'too-large'), message: 'Too large to compare.', cap: limits.maxRanges, capUnit: 'ranges' };
    }
    const items: ChangeItem[] = ranges.slice(0, CAPS.itemsPerGroup).map((r) => ({
        change: 'changed' as const,
        location: `${offsetLabel(r.start)} - ${offsetLabel(r.end - 1)} (${r.end - r.start} bytes)`,
        before: hex(before, r.start, r.end - r.start),
        after: hex(after, r.start, r.end - r.start),
    }));
    let total = ranges.length;
    if (before.length !== after.length && common <= limits.maxScan) {
        total++;
        const grew = after.length > before.length;
        if (items.length < CAPS.itemsPerGroup) {
            items.push(grew
                ? { change: 'added', location: `${offsetLabel(common)} - ${offsetLabel(after.length - 1)} (${after.length - common} bytes)`, after: hex(after, common, after.length - common) }
                : { change: 'removed', location: `${offsetLabel(common)} - ${offsetLabel(before.length - 1)} (${before.length - common} bytes)`, before: hex(before, common, before.length - common) });
        }
    }
    if (total === 0 && common <= limits.maxScan) return emptySummary('bytes', before.length, after.length);
    const partial = common > limits.maxScan;
    if (total === 0) return { ...emptySummary('bytes', before.length, after.length), partial: true };
    return {
        status: 'changed',
        engine: 'bytes',
        headline: { area: 'bytes', count: total },
        groups: [{ area: 'bytes', total, items }],
        sizeBefore: before.length,
        sizeAfter: after.length,
        ...(partial ? { partial: true } : {}),
    };
}

/** First 8 bytes of the SHA-256 of the content, as hex. */
export async function shortHash(bytes: Uint8Array): Promise<string> {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
    return Array.from(new Uint8Array(digest).subarray(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** For a file with no better comparison: only whether it changed, its size and a hash of each side. */
export async function compareOpaque(before: Uint8Array, after: Uint8Array): Promise<ChangeSummary> {
    const [a, b] = await Promise.all([shortHash(before), shortHash(after)]);
    if (a === b && before.length === after.length) return emptySummary('file', before.length, after.length);
    const items: ChangeItem[] = [
        { change: 'changed', location: 'size', before: `${before.length} bytes`, after: `${after.length} bytes` },
        { change: 'changed', location: 'SHA-256 (first 8 bytes)', before: a, after: b },
    ];
    return { status: 'changed', engine: 'file', headline: { area: 'file', count: 1 }, groups: [{ area: 'file', total: 2, items }], sizeBefore: before.length, sizeAfter: after.length };
}
