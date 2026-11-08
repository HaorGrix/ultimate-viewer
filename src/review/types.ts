/** Shapes shared by the "Review changes" engines, the host controller and the page. Pure types plus a few constants. */

/** Where the content to compare against comes from. */
export type BaselineKind = 'previous' | 'git' | 'saved';
export const BASELINE_KINDS: readonly BaselineKind[] = ['previous', 'git', 'saved'];

export function isBaselineKind(value: unknown): value is BaselineKind {
    return typeof value === 'string' && (BASELINE_KINDS as readonly string[]).includes(value);
}

export interface BaselineInfo {
    readonly kind: BaselineKind;
    readonly available: boolean;
    /** Size of the baseline content when known. */
    readonly bytes?: number;
}

/** The kind of area a group of changes belongs to. The page turns it into a translated heading. */
export type ChangeArea =
    | 'lines' | 'keys' | 'cells' | 'rows' | 'sheets' | 'pages' | 'slides' | 'paragraphs' | 'entries'
    | 'tables' | 'schema' | 'bytes' | 'image' | 'file';

export type ChangeKind = 'added' | 'removed' | 'changed';

/** A place in the document the page may be able to jump to. Plain data only. */
export type Place =
    | { readonly kind: 'line'; readonly line: number }
    | { readonly kind: 'cell'; readonly sheet: string; readonly row: number; readonly col: number }
    | { readonly kind: 'page'; readonly page: number }
    | { readonly kind: 'slide'; readonly slide: number }
    | { readonly kind: 'sheet'; readonly sheet: string };

export interface ChangeItem {
    readonly change: ChangeKind;
    /** Human readable place, for example "line 12", "Sheet1!B4", "page 3". Always present: it is shown when Go to is unavailable. */
    readonly location: string;
    readonly before?: string;
    readonly after?: string;
    readonly place?: Place;
}

export interface ChangeGroup {
    readonly area: ChangeArea;
    /** Optional qualifier, such as a sheet or table name. */
    readonly label?: string;
    /** All changes found in this area, also when `items` was capped. */
    readonly total: number;
    readonly items: readonly ChangeItem[];
}

/** The one-line count shown in the toolbar chip. The page builds the translated sentence from it. */
export interface Headline {
    readonly area: ChangeArea | 'mixed';
    readonly count: number;
    /** For pages and slides: the numbers, capped. */
    readonly list?: readonly number[];
}

export type CompareStatus = 'changed' | 'identical' | 'too-large' | 'unsupported' | 'failed';

/** Cells to outline in a spreadsheet, per sheet, one-based row and column of the new content. */
export interface CellMarks {
    readonly sheet: string;
    readonly cells: readonly (readonly [number, number])[];
}

export interface ChangeSummary {
    readonly status: CompareStatus;
    /** Name of the engine that produced the result, for support and tests. */
    readonly engine: string;
    readonly headline: Headline;
    readonly groups: readonly ChangeGroup[];
    /** Unified diff text for the text types, capped. */
    readonly unified?: string;
    readonly marks?: readonly CellMarks[];
    /** Why the result is not a normal comparison (too large, failed, unsupported). Plain English; the page may translate known ones. */
    readonly message?: string;
    /** The limit that was hit, in the unit named by `capUnit`. */
    readonly cap?: number;
    readonly capUnit?: string;
    readonly sizeBefore: number;
    readonly sizeAfter: number;
    /** True when the extracted text of a document was cut by the extraction limits, so the comparison covers only the start. */
    readonly partial?: boolean;
    /** True when items were removed to keep the message small. The totals stay exact. */
    readonly trimmed?: boolean;
    /** Set for images: the page runs the pixel comparison with these facts. */
    readonly image?: { readonly before: ImageFacts | null; readonly after: ImageFacts | null };
}

export interface ImageFacts {
    readonly format: string;
    readonly width: number;
    readonly height: number;
}

/** Caps that keep every result small enough to post to the page. */
export const CAPS = {
    itemsPerGroup: 200,
    groups: 40,
    cellMarksPerSheet: 5000,
    unifiedChars: 200_000,
    textChars: 300,
    /** The whole summary as JSON stays under this many characters. */
    messageChars: 300_000,
    listNumbers: 30,
} as const;

export function emptySummary(engine: string, sizeBefore: number, sizeAfter: number, status: CompareStatus = 'identical'): ChangeSummary {
    return { status, engine, headline: { area: 'mixed', count: 0 }, groups: [], sizeBefore, sizeAfter };
}

/** Shortens a value for display. */
export function clip(text: string, max: number = CAPS.textChars): string {
    return text.length > max ? `${text.slice(0, max)}...` : text;
}
