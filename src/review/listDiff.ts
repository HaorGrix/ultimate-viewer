import { CAPS, type ChangeItem, type ChangeSummary, emptySummary } from './types';

export interface ArchiveEntry {
    readonly name: string;
    readonly size: number;
    readonly directory: boolean;
}

export interface ListOptions {
    readonly sizeBefore: number;
    readonly sizeAfter: number;
}

/** Entries added, removed, or with a different size. Two entries with the same name and size are taken as equal. */
export function compareEntries(before: readonly ArchiveEntry[], after: readonly ArchiveEntry[], o: ListOptions): ChangeSummary {
    const a = new Map(before.map((e) => [e.name, e]));
    const b = new Map(after.map((e) => [e.name, e]));
    const items: ChangeItem[] = [];
    let total = 0;
    const add = (item: ChangeItem): void => {
        total++;
        if (items.length < CAPS.itemsPerGroup) items.push(item);
    };
    for (const [name, entry] of a) {
        const next = b.get(name);
        if (!next) add({ change: 'removed', location: name, before: `${entry.size} bytes` });
        else if (next.size !== entry.size) add({ change: 'changed', location: name, before: `${entry.size} bytes`, after: `${next.size} bytes` });
    }
    for (const [name, entry] of b) if (!a.has(name)) add({ change: 'added', location: name, after: `${entry.size} bytes` });
    if (total === 0) return emptySummary('entries', o.sizeBefore, o.sizeAfter);
    return { status: 'changed', engine: 'entries', headline: { area: 'entries', count: total }, groups: [{ area: 'entries', total, items }], sizeBefore: o.sizeBefore, sizeAfter: o.sizeAfter };
}
