import { columnIndex } from '../extract/tables';

/** One sheet or one delimited file as rows of cell text. Row 1 and column 1 are index 0. */
export interface Sheet {
    readonly name: string;
    readonly rows: readonly (readonly string[])[];
}

export interface ParseLimits {
    readonly maxRows: number;
    readonly maxColumns: number;
}

export const DEFAULT_PARSE_LIMITS: ParseLimits = { maxRows: 200_000, maxColumns: 2_000 };

export type ParsedGrid = { readonly ok: true; readonly rows: string[][] } | { readonly ok: false; readonly cap: number; readonly capUnit: 'rows' | 'columns' };

/** Parses delimited text (RFC 4180 quoting) without recursion, stopping with a result when a limit is exceeded. */
export function parseDelimited(text: string, delimiter: string, limits: ParseLimits = DEFAULT_PARSE_LIMITS): ParsedGrid {
    const rows: string[][] = [];
    let row: string[] = [];
    let cell = '';
    let quoted = false;
    let started = false;
    const endRow = (): ParsedGrid | null => {
        row.push(cell);
        cell = '';
        if (row.length > limits.maxColumns) return { ok: false, cap: limits.maxColumns, capUnit: 'columns' };
        rows.push(row);
        row = [];
        started = false;
        return rows.length > limits.maxRows ? { ok: false, cap: limits.maxRows, capUnit: 'rows' } : null;
    };
    const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    for (let i = 0; i < source.length; i++) {
        const ch = source[i];
        started = true;
        if (quoted) {
            if (ch === '"') {
                if (source[i + 1] === '"') {
                    cell += '"';
                    i++;
                } else quoted = false;
            } else cell += ch;
        } else if (ch === '"' && cell === '') {
            quoted = true;
        } else if (ch === delimiter) {
            row.push(cell);
            cell = '';
        } else if (ch === '\n' || ch === '\r') {
            if (ch === '\r' && source[i + 1] === '\n') i++;
            const stop = endRow();
            if (stop) return stop;
        } else cell += ch;
    }
    if (started) {
        const stop = endRow();
        if (stop) return stop;
    }
    return { ok: true, rows };
}

/** Splits one Markdown table row written by the extractor: `| a | b\|c |`, with `\|` and `\\` escaped. */
export function splitMarkdownRow(line: string): string[] {
    let body = line.trim();
    if (body.startsWith('|')) body = body.slice(1);
    if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1);
    const cells: string[] = [];
    let cell = '';
    for (let i = 0; i < body.length; i++) {
        const ch = body[i];
        if (ch === '\\' && i + 1 < body.length) {
            cell += body[++i];
        } else if (ch === '|') {
            cells.push(cell.trim());
            cell = '';
        } else cell += ch;
    }
    cells.push(cell.trim());
    return cells;
}

/**
 * Turns the text the extraction core writes for a workbook ("## Sheet: name", a "range" line, a Markdown table) back
 * into sheets. Rows start at row 1 even when the sheet's used range does not.
 */
export function parseExtractedSheets(text: string, limits: ParseLimits = DEFAULT_PARSE_LIMITS): { sheets: Sheet[]; capped: boolean } {
    const sheets: Sheet[] = [];
    let capped = false;
    const lines = text.split('\n');
    let i = 0;
    while (i < lines.length) {
        const header = /^## Sheet: (.*?)(?: \(hidden\))?$/.exec(lines[i]);
        if (!header) {
            i++;
            continue;
        }
        const name = header[1];
        i++;
        let r0 = 0;
        let c0 = 0;
        const range = /^range ([A-Z]+)(\d+):/.exec(lines[i] ?? '');
        if (range) {
            c0 = columnIndex(range[1]);
            r0 = Number(range[2]) - 1;
            i++;
        }
        while (i < lines.length && !lines[i].startsWith('|') && !lines[i].startsWith('## ') && lines[i] !== '(empty)') i++;
        const table: string[][] = [];
        while (i < lines.length && lines[i].startsWith('|')) {
            table.push(splitMarkdownRow(lines[i]));
            i++;
        }
        if (table.length > 1) table.splice(1, 1);
        if (r0 + table.length > limits.maxRows || c0 > limits.maxColumns) {
            capped = true;
            sheets.push({ name, rows: [] });
            continue;
        }
        const pad = c0 > 0 ? Array.from({ length: c0 }, () => '') : [];
        const rows: string[][] = [];
        for (let r = 0; r < r0; r++) rows.push([]);
        for (const cells of table) rows.push(c0 > 0 ? [...pad, ...cells] : cells);
        sheets.push({ name, rows });
    }
    return { sheets, capped };
}
