/** Markdown table and A1 range helpers shared by the extractors. */

export function mdCell(value: string): string {
    return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

export function mdRow(cells: readonly string[]): string {
    return `| ${cells.map(mdCell).join(' | ')} |`;
}

/** Renders rows as a Markdown table; the first row is the header. Pads short rows. */
export function mdTable(rows: readonly (readonly string[])[]): string[] {
    if (rows.length === 0) return [];
    const width = Math.max(...rows.map((r) => r.length), 1);
    const pad = (r: readonly string[]): string[] => Array.from({ length: width }, (_, i) => r[i] ?? '');
    const out = [mdRow(pad(rows[0])), mdRow(Array.from({ length: width }, () => '---'))];
    for (let i = 1; i < rows.length; i++) out.push(mdRow(pad(rows[i])));
    return out;
}

export function columnName(index: number): string {
    let n = index + 1;
    let s = '';
    while (n > 0) {
        const r = (n - 1) % 26;
        s = String.fromCharCode(65 + r) + s;
        n = Math.floor((n - 1) / 26);
    }
    return s;
}

export function columnIndex(letters: string): number {
    let n = 0;
    for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
}

export interface CellRange {
    r0: number;
    c0: number;
    r1: number;
    c1: number;
}

/** Parses "B2", "B2:D20", "A:C" or "3:7" into zero-based inclusive bounds. Returns undefined when invalid. */
export function parseRange(text: string, maxRow: number, maxCol: number): CellRange | undefined {
    const m = /^\s*([A-Za-z]{0,3})(\d{0,7})(?::([A-Za-z]{0,3})(\d{0,7}))?\s*$/.exec(text);
    if (!m || (m[1] === '' && m[2] === '')) return undefined;
    const c0 = m[1] ? columnIndex(m[1]) : 0;
    const r0 = m[2] ? parseInt(m[2], 10) - 1 : 0;
    const hasEnd = m[3] !== undefined || m[4] !== undefined;
    const c1 = hasEnd ? (m[3] ? columnIndex(m[3]) : maxCol) : m[1] ? c0 : maxCol;
    const r1 = hasEnd ? (m[4] ? parseInt(m[4], 10) - 1 : maxRow) : m[2] ? r0 : maxRow;
    if (r0 < 0 || r1 < r0 || c1 < c0) return undefined;
    return { r0, c0, r1, c1 };
}
