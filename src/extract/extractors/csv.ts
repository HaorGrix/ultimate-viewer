import { decodeText } from '../bytes';
import type { Ctx } from '../context';
import { writeGrid } from './grid';
import type { Extractor } from './types';

const MAX_DECODE_BYTES = 64 * 1024 * 1024;

/** Quote-aware streaming CSV reader. Calls `onRow` per record; stops when it returns false. */
export function scanCsv(text: string, delimiter: string, onRow: (cells: string[], index: number) => boolean): number {
    let i = 0;
    let rows = 0;
    const n = text.length;
    let cells: string[] = [];
    let field = '';
    let inQuotes = false;
    let sawAny = false;
    while (i < n) {
        const ch = text[i];
        if (inQuotes) {
            if (ch === '"') {
                if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
                inQuotes = false;
            } else field += ch;
            i++;
            continue;
        }
        if (ch === '"' && field === '') { inQuotes = true; sawAny = true; i++; continue; }
        if (ch === delimiter) { cells.push(field); field = ''; sawAny = true; i++; continue; }
        if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && text[i + 1] === '\n') i++;
            i++;
            cells.push(field);
            const keep = onRow(cells, rows);
            rows++;
            cells = [];
            field = '';
            sawAny = false;
            if (!keep) return rows;
            continue;
        }
        field += ch;
        sawAny = true;
        i++;
    }
    if (sawAny || field !== '' || cells.length) {
        cells.push(field);
        onRow(cells, rows);
        rows++;
    }
    return rows;
}

function load(ctx: Ctx): { text: string; delimiter: string } {
    const cut = ctx.bytes.length > MAX_DECODE_BYTES;
    const decoded = decodeText(cut ? ctx.bytes.subarray(0, MAX_DECODE_BYTES) : ctx.bytes);
    if (cut) ctx.more(`Only the first ${MAX_DECODE_BYTES / 1024 / 1024} MiB of the file are parsed.`);
    ctx.meta('encoding', decoded.encoding);
    let delimiter = ctx.kind === 'tsv' ? '\t' : ',';
    if (ctx.kind === 'csv') {
        const head = decoded.text.slice(0, 4096).split('\n')[0] ?? '';
        const counts: [string, number][] = [[',', 0], [';', 0], ['\t', 0], ['|', 0]];
        for (const c of counts) c[1] = head.split(c[0]).length - 1;
        counts.sort((a, b) => b[1] - a[1]);
        if (counts[0][1] > 0) delimiter = counts[0][0];
    }
    ctx.meta('delimiter', delimiter === '\t' ? 'tab' : delimiter);
    return { text: decoded.text, delimiter };
}

function describeFrom(ctx: Ctx, text: string, delimiter: string): void {
    let cols = 0;
    const maxCols = ctx.limits.maxColumns;
    const rows = scanCsv(text, delimiter, (cells, idx) => {
        if (idx % 4096 === 0) ctx.check();
        if (idx < 2000) cols = Math.max(cols, cells.length);
        return true;
    });
    ctx.structure.sheets = [{ name: ctx.name, rows, columns: Math.min(cols, maxCols), hidden: false }];
    if (cols > maxCols) ctx.more(`The file has ${cols} columns; only the first ${maxCols} are shown.`);
}

function rowChars(cells: readonly string[]): number {
    let n = 3;
    for (const c of cells) n += c.length + 3;
    return n;
}

export const csvExtractor: Extractor = {
    async describe(ctx) {
        const { text, delimiter } = load(ctx);
        describeFrom(ctx, text, delimiter);
    },
    async read(ctx) {
        const { text, delimiter } = load(ctx);
        describeFrom(ctx, text, delimiter);
        const range = ctx.selector.rows;
        const first = range ? Math.max(1, range[0]) : 1;
        const lastWanted = Math.min(range ? range[1] : Infinity, first + ctx.limits.maxRowsPerSheet - 1);
        const maxCols = ctx.limits.maxColumns;
        const header: string[][] = [];
        const body: string[][] = [];
        let chars = 0;
        scanCsv(text, delimiter, (cells, idx) => {
            const row = idx + 1;
            if (idx % 4096 === 0) ctx.check();
            const cut = cells.length > maxCols ? cells.slice(0, maxCols) : cells;
            if (row === 1 && first > 1) header.push(cut);
            if (row >= first && row <= lastWanted) { body.push(cut); chars += rowChars(cut); }
            return row < lastWanted && chars < ctx.sink.cap * 1.2;
        });
        const sheet = ctx.structure.sheets?.[0];
        const total = sheet?.rows ?? 0;
        const rows = [...header, ...body];
        const written = writeGrid(ctx, ctx.name, rows, { r0: header.length ? 0 : first - 1, c0: 0 }, total, sheet?.columns ?? 0, header.length ? [`header row 1, then rows ${first} onward`] : [], first + body.length - 1);
        const dataWritten = Math.max(0, written - header.length);
        const nextRow = first + dataWritten;
        if (nextRow <= total) ctx.more(`Rows ${nextRow}-${total} were not returned. Use the rows selector to continue.`);
        ctx.cover('cell values', 'yes');
        ctx.cover('formulas', 'no');
    },
};
