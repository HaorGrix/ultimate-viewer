import { type DiffLimits, DEFAULT_LINE_LIMITS, diffSequences, splitLines } from './lineDiff';
import { compareText, type TextCompareOptions } from './textDiff';
import { CAPS, type ChangeItem, type ChangeSummary, clip, emptySummary } from './types';

/** The text of each page or slide, by its one-based number. */
export type Units = ReadonlyMap<number, string>;

const MARKER = /^--- (page|slide) (\d+) of \d+.*---$/;

/** Splits the extraction core's text for a PDF ("--- page 3 of 9 ---") or a presentation ("--- slide 2 of 5 ---") into units. */
export function splitUnits(text: string, noun: 'page' | 'slide'): Map<number, string> {
    const units = new Map<number, string>();
    let current = -1;
    let lines: string[] = [];
    const flush = (): void => {
        if (current >= 0) units.set(current, lines.join('\n').trim());
    };
    for (const line of text.split('\n')) {
        const match = MARKER.exec(line);
        if (match && match[1] === noun) {
            flush();
            current = Number(match[2]);
            lines = [];
        } else if (current >= 0) lines.push(line);
    }
    flush();
    return units;
}

const normalise = (text: string): string => text.replace(/\s+/g, ' ').trim();

export interface UnitOptions {
    readonly noun: 'page' | 'slide';
    readonly sizeBefore: number;
    readonly sizeAfter: number;
    readonly nameBefore: string;
    readonly nameAfter: string;
    readonly limits?: DiffLimits;
    readonly partial?: boolean;
}

/** Changed, added and removed pages or slides, with a line diff of the text on each changed one. */
export function compareUnits(before: Units, after: Units, o: UnitOptions, fullBefore: string, fullAfter: string): ChangeSummary {
    const engine = o.noun === 'page' ? 'pages' : 'slides';
    const area = o.noun === 'page' ? 'pages' : 'slides';
    const limits = o.limits ?? DEFAULT_LINE_LIMITS;
    const numbers = [...new Set([...before.keys(), ...after.keys()])].sort((x, y) => x - y);
    const items: ChangeItem[] = [];
    const listed: number[] = [];
    let total = 0;
    for (const n of numbers) {
        const a = before.get(n);
        const b = after.get(n);
        const place = o.noun === 'page' ? { kind: 'page' as const, page: n } : { kind: 'slide' as const, slide: n };
        let item: ChangeItem | null = null;
        if (a === undefined) item = { change: 'added', location: `${o.noun} ${n}`, after: clip(b ?? ''), place };
        else if (b === undefined) item = { change: 'removed', location: `${o.noun} ${n}`, before: clip(a) };
        else if (normalise(a) !== normalise(b)) {
            const lineDiff = diffSequences(splitLines(a), splitLines(b), limits);
            let beforeText = a;
            let afterText = b;
            if (lineDiff.ok && lineDiff.edits.length > 0) {
                const edit = lineDiff.edits[0];
                beforeText = splitLines(a).slice(edit.aStart, edit.aEnd).join('\n');
                afterText = splitLines(b).slice(edit.bStart, edit.bEnd).join('\n');
            }
            item = { change: 'changed', location: `${o.noun} ${n}`, ...(beforeText ? { before: clip(beforeText) } : {}), ...(afterText ? { after: clip(afterText) } : {}), place };
        }
        if (!item) continue;
        total++;
        if (listed.length < CAPS.listNumbers) listed.push(n);
        if (items.length < CAPS.itemsPerGroup) items.push(item);
    }
    if (total === 0) return { ...emptySummary(engine, o.sizeBefore, o.sizeAfter), ...(o.partial ? { partial: true } : {}) };
    const textOptions: TextCompareOptions = { nameBefore: o.nameBefore, nameAfter: o.nameAfter, sizeBefore: o.sizeBefore, sizeAfter: o.sizeAfter, limits };
    const whole = compareText(fullBefore, fullAfter, textOptions);
    return {
        status: 'changed',
        engine,
        headline: { area, count: total, list: listed },
        groups: [{ area, total, items }],
        ...(whole.unified ? { unified: whole.unified } : {}),
        sizeBefore: o.sizeBefore,
        sizeAfter: o.sizeAfter,
        ...(o.partial ? { partial: true } : {}),
    };
}
