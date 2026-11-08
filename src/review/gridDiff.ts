import { columnName } from '../extract/tables';
import { DEFAULT_LINE_LIMITS, type DiffLimits, diffSequences } from './lineDiff';
import type { Sheet } from './gridParse';
import { CAPS, type CellMarks, type ChangeGroup, type ChangeItem, type ChangeSummary, clip, emptySummary } from './types';

export interface GridLimits {
    /** Rows per sheet on either side. */
    readonly maxRows: number;
    /** Cells compared in all sheets together. */
    readonly maxCells: number;
    readonly line: DiffLimits;
}

export const DEFAULT_GRID_LIMITS: GridLimits = { maxRows: 200_000, maxCells: 20_000_000, line: { ...DEFAULT_LINE_LIMITS, maxEdits: 5_000 } };

export interface GridOptions {
    readonly sizeBefore: number;
    readonly sizeAfter: number;
    readonly limits?: GridLimits;
    readonly partial?: boolean;
    /** A delimited file has one unnamed sheet: locations are written without a sheet name. */
    readonly single?: boolean;
    readonly engine?: string;
}

interface SheetResult {
    cells: number;
    rowsAdded: number;
    rowsRemoved: number;
    cellItems: ChangeItem[];
    rowItems: ChangeItem[];
    marks: [number, number][];
    positional: boolean;
}

const rowKey = (row: readonly string[]): string => {
    let end = row.length;
    while (end > 0 && row[end - 1] === '') end--;
    return row.slice(0, end).join('\u0001');
};

function cellChange(before: string | undefined, after: string | undefined): 'added' | 'removed' | 'changed' | null {
    const a = before ?? '';
    const b = after ?? '';
    if (a === b) return null;
    if (a === '') return 'added';
    if (b === '') return 'removed';
    return 'changed';
}

function compareSheet(name: string, a: readonly (readonly string[])[], b: readonly (readonly string[])[], single: boolean, limits: GridLimits): SheetResult {
    const out: SheetResult = { cells: 0, rowsAdded: 0, rowsRemoved: 0, cellItems: [], rowItems: [], marks: [], positional: false };
    const where = (cell: string): string => (single ? cell : `${name}!${cell}`);
    const diff = diffSequences(a.map(rowKey), b.map(rowKey), limits.line);
    const edits = diff.ok ? diff.edits : [{ aStart: 0, aEnd: a.length, bStart: 0, bEnd: b.length }];
    out.positional = !diff.ok;
    // A positional pass cannot tell an insertion from a rewrite, so it only compares row i with row i.
    for (const edit of edits) {
        const removed = edit.aEnd - edit.aStart;
        const added = edit.bEnd - edit.bStart;
        const paired = Math.min(removed, added);
        for (let k = 0; k < paired; k++) {
            const ra = a[edit.aStart + k];
            const rb = b[edit.bStart + k];
            const rowNumber = edit.bStart + k + 1;
            const width = Math.max(ra.length, rb.length);
            for (let c = 0; c < width; c++) {
                const change = cellChange(ra[c], rb[c]);
                if (!change) continue;
                out.cells++;
                if (change !== 'removed' && out.marks.length < CAPS.cellMarksPerSheet) out.marks.push([rowNumber, c + 1]);
                if (out.cellItems.length < CAPS.itemsPerGroup) {
                    const ref = `${columnName(c)}${rowNumber}`;
                    out.cellItems.push({
                        change,
                        location: where(ref),
                        ...(ra[c] ? { before: clip(ra[c]) } : {}),
                        ...(rb[c] ? { after: clip(rb[c]) } : {}),
                        place: { kind: 'cell', sheet: name, row: rowNumber, col: c + 1 },
                    });
                }
            }
        }
        for (let k = paired; k < removed; k++) {
            out.rowsRemoved++;
            if (out.rowItems.length < CAPS.itemsPerGroup) {
                out.rowItems.push({ change: 'removed', location: where(`row ${edit.aStart + k + 1} (old)`), before: clip(a[edit.aStart + k].join(' | ')) });
            }
        }
        for (let k = paired; k < added; k++) {
            const rowNumber = edit.bStart + k + 1;
            const row = b[edit.bStart + k];
            out.rowsAdded++;
            row.forEach((value, c) => {
                if (value !== '' && out.marks.length < CAPS.cellMarksPerSheet) out.marks.push([rowNumber, c + 1]);
            });
            if (out.rowItems.length < CAPS.itemsPerGroup) {
                out.rowItems.push({ change: 'added', location: where(`row ${rowNumber}`), after: clip(row.join(' | ')), place: { kind: 'cell', sheet: name, row: rowNumber, col: 1 } });
            }
        }
    }
    return out;
}

/** Cell-level comparison of two workbooks (or two delimited files, as one sheet each). */
export function compareGrids(before: readonly Sheet[], after: readonly Sheet[], o: GridOptions): ChangeSummary {
    const limits = o.limits ?? DEFAULT_GRID_LIMITS;
    const engine = o.engine ?? 'cells';
    const tooLarge = (cap: number, unit: string): ChangeSummary => ({ ...emptySummary(engine, o.sizeBefore, o.sizeAfter, 'too-large'), message: 'Too large to compare.', cap, capUnit: unit });
    let cells = 0;
    for (const sheet of [...before, ...after]) {
        if (sheet.rows.length > limits.maxRows) return tooLarge(limits.maxRows, 'rows');
        for (const row of sheet.rows) cells += row.length;
        if (cells > limits.maxCells * 2) return tooLarge(limits.maxCells, 'cells');
    }
    const groups: ChangeGroup[] = [];
    const marks: CellMarks[] = [];
    const sheetItems: ChangeItem[] = [];
    let totalCells = 0;
    let totalRows = 0;
    let sheetChanges = 0;
    let positional = false;
    const afterByName = new Map(after.map((s) => [s.name, s]));
    const beforeNames = new Set(before.map((s) => s.name));
    for (const sheet of before) {
        const next = afterByName.get(sheet.name);
        if (!next) {
            sheetChanges++;
            sheetItems.push({ change: 'removed', location: sheet.name });
            continue;
        }
        const result = compareSheet(sheet.name, sheet.rows, next.rows, o.single === true, limits);
        positional ||= result.positional;
        totalCells += result.cells;
        totalRows += result.rowsAdded + result.rowsRemoved;
        const label = o.single ? undefined : sheet.name;
        if (result.cells > 0 && groups.length < CAPS.groups) groups.push({ area: 'cells', ...(label ? { label } : {}), total: result.cells, items: result.cellItems });
        if (result.rowsAdded + result.rowsRemoved > 0 && groups.length < CAPS.groups) groups.push({ area: 'rows', ...(label ? { label } : {}), total: result.rowsAdded + result.rowsRemoved, items: result.rowItems });
        if (result.marks.length > 0) marks.push({ sheet: sheet.name, cells: result.marks });
    }
    for (const sheet of after) {
        if (beforeNames.has(sheet.name)) continue;
        sheetChanges++;
        sheetItems.push({ change: 'added', location: sheet.name, place: { kind: 'sheet', sheet: sheet.name } });
    }
    if (sheetItems.length > 0) groups.unshift({ area: 'sheets', total: sheetChanges, items: sheetItems.slice(0, CAPS.itemsPerGroup) });
    const total = totalCells + totalRows + sheetChanges;
    if (total === 0) return { ...emptySummary(engine, o.sizeBefore, o.sizeAfter), ...(o.partial ? { partial: true } : {}) };
    const headline = totalRows === 0 && sheetChanges === 0 ? { area: 'cells' as const, count: totalCells } : { area: 'mixed' as const, count: total };
    return {
        status: 'changed',
        engine,
        headline,
        groups,
        ...(marks.length > 0 ? { marks } : {}),
        ...(positional ? { message: 'This sheet is large and was compared by row position, so an inserted row can show as many changed cells.' } : {}),
        sizeBefore: o.sizeBefore,
        sizeAfter: o.sizeAfter,
        ...(o.partial ? { partial: true } : {}),
    };
}
