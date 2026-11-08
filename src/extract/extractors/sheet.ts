import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { isOle } from '../detect';
import { loadUmd } from '../libs';
import { parseRange } from '../tables';
import type { SheetInfo } from '../types';
import { writeGrid } from './grid';
import { assertOdfNotEncrypted, hasEncryptionStream, openPackage } from './officePackage';
import type { Extractor } from './types';

interface Cell {
    v?: string | number | boolean | Date;
    w?: string;
    f?: string;
    t?: string;
}

interface WorkSheet {
    [key: string]: unknown;
    '!ref'?: string;
    '!fullref'?: string;
    '!merges'?: { s: { r: number; c: number }; e: { r: number; c: number } }[];
}

interface Workbook {
    SheetNames: string[];
    Sheets: Record<string, WorkSheet>;
    Props?: { Title?: string; Author?: string; Subject?: string; CreatedDate?: Date | string; ModifiedDate?: Date | string };
    Workbook?: { Sheets?: { Hidden?: number }[] };
}

interface Xlsx {
    read(data: Uint8Array, opts: Record<string, unknown>): Workbook;
    utils: {
        decode_range(ref: string): { s: { r: number; c: number }; e: { r: number; c: number } };
        encode_cell(c: { r: number; c: number }): string;
        encode_range(r: { s: { r: number; c: number }; e: { r: number; c: number } }): string;
    };
}

/**
 * The package is inflated once here with a hard output cap per entry and a cap on the total before SheetJS sees it,
 * so a package that lies about its sizes cannot reach SheetJS's own unbounded inflater.
 */
function verifyZipPackage(ctx: Ctx): void {
    const pkg = openPackage(ctx, 'spreadsheet');
    if (pkg.zip.find('META-INF/manifest.xml')) assertOdfNotEncrypted(ctx, pkg);
    const zip = pkg.zip;
    let total = 0;
    for (const entry of zip.entries) {
        ctx.check();
        if (entry.directory) continue;
        total += zip.read(entry, ctx.limits.maxEntryBytes).length;
        if (total > ctx.limits.maxUncompressedBytes) throw new ExtractFault('too-large', 'The package inflates beyond the total size limit (possible zip bomb).');
    }
}

function parse(ctx: Ctx, sheetRows: number): Workbook {
    if (isOle(ctx.bytes)) {
        if (hasEncryptionStream(ctx.bytes)) throw new ExtractFault('password-required', 'The workbook is protected by a password. Passwords are never tried.');
    } else if (ctx.kind === 'xls') {
        ctx.warn('The file is named .xls but is not an old binary workbook; it is read as the format it really is.');
        verifyZipPackage(ctx);
    } else {
        verifyZipPackage(ctx);
    }
    const xlsx = loadUmd<Xlsx>(ctx.libDir, 'xlsx.full.min.js');
    try {
        return xlsx.read(ctx.bytes, { type: 'array', cellFormula: true, cellText: true, cellDates: false, cellNF: false, cellHTML: false, bookVBA: false, sheetRows, dense: false, sheetStubs: false });
    } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (/password|encrypt/i.test(message)) throw new ExtractFault('password-required', 'The workbook is protected by a password. Passwords are never tried.');
        throw new ExtractFault('corrupt', `The workbook could not be read: ${message.split('\n')[0].slice(0, 200)}`);
    }
}

function sheetInfos(ctx: Ctx, wb: Workbook, xlsx: Xlsx): SheetInfo[] {
    const infos: SheetInfo[] = [];
    wb.SheetNames.slice(0, ctx.limits.maxSheets).forEach((name, i) => {
        const ws = wb.Sheets[name];
        const ref = ws?.['!fullref'] ?? ws?.['!ref'];
        const r = ref ? xlsx.utils.decode_range(ref) : undefined;
        infos.push({ name, rows: r ? r.e.r - r.s.r + 1 : 0, columns: r ? r.e.c - r.s.c + 1 : 0, hidden: (wb.Workbook?.Sheets?.[i]?.Hidden ?? 0) !== 0 });
    });
    if (wb.SheetNames.length > ctx.limits.maxSheets) ctx.more(`The workbook has ${wb.SheetNames.length} sheets; only the first ${ctx.limits.maxSheets} are listed.`);
    return infos;
}

function props(ctx: Ctx, wb: Workbook): void {
    ctx.meta('title', wb.Props?.Title);
    ctx.meta('author', wb.Props?.Author);
    ctx.meta('subject', wb.Props?.Subject);
    const c = wb.Props?.CreatedDate;
    if (c) ctx.meta('created', c instanceof Date ? c.toISOString() : String(c));
    ctx.meta('sheets', wb.SheetNames.length);
}

function cellText(c: Cell | undefined): string {
    if (!c) return '';
    const base = c.w ?? (c.v === undefined || c.v === null ? '' : c.v instanceof Date ? c.v.toISOString() : String(c.v));
    return c.f ? `${base} {=${c.f}}` : base;
}

export const sheetExtractor: Extractor = {
    async describe(ctx) {
        const wb = parse(ctx, 1);
        const xlsx = loadUmd<Xlsx>(ctx.libDir, 'xlsx.full.min.js');
        props(ctx, wb);
        ctx.structure.sheets = sheetInfos(ctx, wb, xlsx);
    },

    async read(ctx) {
        const sel = ctx.selector;
        const rangeSpec = sel.range;
        const probe = rangeSpec ? parseRange(rangeSpec, 1_048_575, 16_383) : undefined;
        if (rangeSpec && !probe) throw new ExtractFault('invalid-argument', `The range "${rangeSpec}" is not a valid A1 range.`);
        const rowFrom = probe ? probe.r0 + 1 : sel.rows ? sel.rows[0] : 1;
        const rowTo = probe ? Math.min(probe.r1 + 1, rowFrom + ctx.limits.maxRowsPerSheet - 1) : Math.min(sel.rows ? sel.rows[1] : Infinity, rowFrom + ctx.limits.maxRowsPerSheet - 1);
        const wb = parse(ctx, Math.min(rowTo, 1_048_576));
        const xlsx = loadUmd<Xlsx>(ctx.libDir, 'xlsx.full.min.js');
        props(ctx, wb);
        const infos = sheetInfos(ctx, wb, xlsx);
        ctx.structure.sheets = infos;

        let names = infos.map((s) => s.name);
        if (sel.sheet !== undefined) {
            const byName = typeof sel.sheet === 'string' ? names.find((n) => n === sel.sheet) : undefined;
            const pick = byName ?? (typeof sel.sheet === 'number' ? names[sel.sheet] : undefined);
            if (!pick) throw new ExtractFault('invalid-argument', `The workbook has no sheet "${String(sel.sheet)}". Sheets: ${names.join(', ')}.`);
            names = [pick];
        }
        for (const name of names) {
            if (ctx.sink.full) break;
            ctx.check();
            const ws = wb.Sheets[name];
            const info = infos.find((s) => s.name === name) as SheetInfo;
            const refText = ws?.['!ref'];
            const title = `Sheet: ${name}${info.hidden ? ' (hidden)' : ''}`;
            if (!ws || !refText) { writeGrid(ctx, title, [], { r0: 0, c0: 0 }, 0, 0); continue; }
            const used = xlsx.utils.decode_range(refText);
            const c0 = Math.max(used.s.c, probe ? probe.c0 : 0);
            const c1 = Math.min(used.e.c, probe ? probe.c1 : Infinity, c0 + ctx.limits.maxColumns - 1);
            const r0 = Math.max(used.s.r, rowFrom - 1);
            const r1 = Math.min(used.e.r, rowTo - 1);
            const rows: string[][] = [];
            let chars = 0;
            for (let r = r0; r <= r1; r++) {
                if (((r - r0) & 255) === 0) ctx.check();
                const row: string[] = [];
                for (let c = c0; c <= c1; c++) {
                    const t = cellText(ws[xlsx.utils.encode_cell({ r, c })] as Cell | undefined);
                    row.push(t);
                    chars += t.length + 3;
                }
                rows.push(row);
                if (chars > ctx.sink.cap * 1.2) break;
            }
            const notes: string[] = [];
            const m = ws['!merges'];
            if (m?.length) {
                notes.push(`merged cells: ${m.slice(0, 30).map((x) => xlsx.utils.encode_range(x)).join(', ')}${m.length > 30 ? ', ...' : ''} (value is in the top-left cell)`);
            }
            if (info.columns > ctx.limits.maxColumns) ctx.more(`Sheet "${name}" has ${info.columns} columns; only ${ctx.limits.maxColumns} are shown.`);
            const written = writeGrid(ctx, title, rows, { r0, c0 }, info.rows, info.columns, notes);
            const lastWritten = r0 + written;
            if (lastWritten < info.rows && !probe) ctx.more(`Sheet "${name}": rows ${lastWritten + 1}-${info.rows} were not returned. Use sheet and rows (or range) to continue.`);
        }
        ctx.meta('hiddenSheets', infos.filter((s) => s.hidden).length);
        ctx.cover('cell values (as formatted)', 'yes');
        ctx.cover('formulas', 'yes');
        ctx.cover('merged cells', 'yes');
        ctx.cover('hidden sheets marked', 'yes');
        ctx.cover('comments and notes', 'no');
        ctx.cover('charts and images', 'no');
        ctx.cover('pivot tables', 'no');
    },
};
