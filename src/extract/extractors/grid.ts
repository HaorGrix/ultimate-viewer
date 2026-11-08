import type { Ctx } from '../context';
import { columnName, mdTable } from '../tables';

export interface GridWindow {
    /** Zero-based first row and column shown. */
    r0: number;
    c0: number;
}

/**
 * Writes one grid (rows of cell strings) as a Markdown table with a coordinate line, stopping when the sink is full.
 * The first row of the window is the table header. Returns the number of rows written.
 */
export function writeGrid(ctx: Ctx, title: string, rows: readonly (readonly string[])[], win: GridWindow, totalRows: number, totalCols: number, notes: readonly string[] = [], lastRow?: number): number {
    const width = Math.max(1, ...rows.map((r) => r.length));
    const last = `${columnName(win.c0 + width - 1)}${lastRow ?? win.r0 + rows.length}`;
    ctx.sink.line(`## ${title}`);
    ctx.sink.line(`range ${columnName(win.c0)}${win.r0 + 1}:${last} of ${totalRows} row(s) x ${totalCols} column(s)`);
    for (const n of notes) ctx.sink.line(n);
    if (rows.length === 0) { ctx.sink.line('(empty)'); ctx.sink.line(); return 0; }
    const lines = mdTable(rows);
    let written = 0;
    for (let i = 0; i < lines.length; i++) {
        ctx.check();
        if (!ctx.sink.line(lines[i])) break;
        if (i >= 2) written++;
    }
    ctx.sink.line();
    return written + 1;
}
