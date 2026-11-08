import { type DiffLimits, DEFAULT_LINE_LIMITS, diffSequences, splitLines, unifiedDiff } from './lineDiff';
import { CAPS, type ChangeItem, type ChangeKind, type ChangeSummary, clip, emptySummary } from './types';

export interface TextCompareOptions {
    readonly nameBefore: string;
    readonly nameAfter: string;
    readonly sizeBefore: number;
    readonly sizeAfter: number;
    readonly limits?: DiffLimits;
    /** The area used for the groups: lines for text, paragraphs for extracted document text. */
    readonly area?: 'lines' | 'paragraphs';
    readonly engine?: string;
    /** True when the text is only the start of the document (the extraction was cut). */
    readonly partial?: boolean;
}

function tooLarge(engine: string, cap: number, unit: string, o: TextCompareOptions): ChangeSummary {
    return { ...emptySummary(engine, o.sizeBefore, o.sizeAfter, 'too-large'), message: 'Too large to compare.', cap, capUnit: unit };
}

/** Line diff of two texts as a change summary, with a unified diff and per-hunk items. */
export function compareText(before: string, after: string, o: TextCompareOptions): ChangeSummary {
    const engine = o.engine ?? 'lines';
    const area = o.area ?? 'lines';
    const a = splitLines(before);
    const b = splitLines(after);
    const result = diffSequences(a, b, o.limits ?? DEFAULT_LINE_LIMITS);
    if (!result.ok) return tooLarge(engine, result.cap, result.capUnit, o);
    if (result.edits.length === 0) return { ...emptySummary(engine, o.sizeBefore, o.sizeAfter), ...(o.partial ? { partial: true } : {}) };
    let changed = 0;
    const items: ChangeItem[] = [];
    for (const edit of result.edits) {
        const removed = edit.aEnd - edit.aStart;
        const added = edit.bEnd - edit.bStart;
        changed += Math.max(removed, added);
        if (items.length >= CAPS.itemsPerGroup) continue;
        const kind: ChangeKind = removed === 0 ? 'added' : added === 0 ? 'removed' : 'changed';
        const first = (kind === 'removed' ? edit.bStart : edit.bStart) + 1;
        const last = Math.max(first, edit.bEnd);
        const noun = area === 'lines' ? 'line' : 'paragraph';
        const location = added === 0 ? `after ${noun} ${edit.bStart}` : first === last ? `${noun} ${first}` : `${noun}s ${first}-${last}`;
        items.push({
            change: kind,
            location,
            ...(removed ? { before: clip(a.slice(edit.aStart, edit.aEnd).join('\n')) } : {}),
            ...(added ? { after: clip(b.slice(edit.bStart, edit.bEnd).join('\n')) } : {}),
            ...(area === 'lines' ? { place: { kind: 'line' as const, line: Math.max(1, added === 0 ? edit.bStart : first) } } : {}),
        });
    }
    return {
        status: 'changed',
        engine,
        headline: { area, count: changed },
        groups: [{ area, total: result.edits.length, items }],
        unified: unifiedDiff(a, b, result.edits, { nameBefore: o.nameBefore, nameAfter: o.nameAfter, maxChars: CAPS.unifiedChars }),
        sizeBefore: o.sizeBefore,
        sizeAfter: o.sizeAfter,
        ...(o.partial ? { partial: true } : {}),
    };
}
