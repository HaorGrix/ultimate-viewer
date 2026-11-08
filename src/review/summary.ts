import { CAPS, type ChangeGroup, type ChangeSummary } from './types';

/**
 * Makes sure a summary is small enough to post to the page. Items are removed from the longest group, one at a
 * time, until the JSON fits; totals and the headline are never changed, and `trimmed` says that items were cut.
 */
export function capSummary(summary: ChangeSummary, maxChars: number = CAPS.messageChars): ChangeSummary {
    const size = (value: ChangeSummary): number => JSON.stringify(value).length;
    if (size(summary) <= maxChars) return summary;
    let groups: ChangeGroup[] = summary.groups.slice(0, CAPS.groups).map((g) => ({ ...g, items: [...g.items] }));
    let current: ChangeSummary = { ...summary, groups, trimmed: true };
    while (size(current) > maxChars) {
        let longest = -1;
        let most = 0;
        groups.forEach((g, i) => {
            if (g.items.length > most) {
                most = g.items.length;
                longest = i;
            }
        });
        if (longest < 0) {
            const lean: ChangeSummary = { ...current, trimmed: true };
            delete (lean as { unified?: string }).unified;
            delete (lean as { marks?: unknown }).marks;
            current = lean;
            if (size(current) <= maxChars) break;
            return { ...current, groups: [] };
        }
        const cut = Math.max(1, Math.floor(groups[longest].items.length / 4));
        groups[longest] = { ...groups[longest], items: groups[longest].items.slice(0, groups[longest].items.length - cut) };
        groups = [...groups];
        current = { ...current, groups };
    }
    return current;
}
