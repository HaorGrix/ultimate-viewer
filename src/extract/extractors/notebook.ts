import { decodeText } from '../bytes';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import type { OutlineItem } from '../types';
import type { Extractor } from './types';

interface Cell {
    cell_type?: string;
    source?: string | string[];
    /** nbformat 3 stores code in `input` and heading levels in `level`. */
    input?: string | string[];
    level?: number;
    outputs?: Output[];
    execution_count?: number | null;
}

interface Output {
    output_type?: string;
    name?: string;
    text?: string | string[];
    data?: Record<string, string | string[]>;
    ename?: string;
    evalue?: string;
}

interface Notebook {
    cells?: Cell[];
    worksheets?: { cells?: Cell[] }[];
    metadata?: { kernelspec?: { name?: string; display_name?: string }; language_info?: { name?: string } };
    nbformat?: number;
}

const MAX_OUTPUT_CHARS = 5000;

function join(v: string | string[] | undefined): string {
    return Array.isArray(v) ? v.join('') : typeof v === 'string' ? v : '';
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

function parse(ctx: Ctx): { nb: Notebook; cells: Cell[] } {
    let nb: Notebook;
    try {
        nb = JSON.parse(decodeText(ctx.bytes).text) as Notebook;
    } catch {
        throw new ExtractFault('corrupt', 'The notebook is not valid JSON (or is nested too deeply to parse).');
    }
    if (typeof nb !== 'object' || nb === null || Array.isArray(nb)) throw new ExtractFault('corrupt', 'The notebook JSON is not an object.');
    const cells = Array.isArray(nb.cells) ? nb.cells : Array.isArray(nb.worksheets?.[0]?.cells) ? (nb.worksheets?.[0]?.cells as Cell[]) : undefined;
    if (!cells) throw new ExtractFault('corrupt', 'The JSON has no "cells" list, so it is not a Jupyter notebook.');
    ctx.meta('nbformat', nb.nbformat ?? null);
    ctx.meta('kernel', nb.metadata?.kernelspec?.display_name ?? nb.metadata?.kernelspec?.name);
    ctx.meta('language', nb.metadata?.language_info?.name);
    ctx.meta('cells', cells.length);
    return { nb, cells };
}

function outline(cells: Cell[]): OutlineItem[] {
    const out: OutlineItem[] = [];
    cells.forEach((c, i) => {
        if (c.cell_type !== 'markdown') return;
        for (const line of join(c.source).split('\n')) {
            const m = /^(#{1,6})\s+(.+)$/.exec(line);
            if (m) out.push({ level: m[1].length, title: m[2].trim().slice(0, 200), target: i + 1 });
        }
    });
    return out.slice(0, 500);
}

function renderOutput(o: Output): string {
    if (o.output_type === 'stream' || o.output_type === 'pyout') return join(o.text);
    if (o.output_type === 'pyerr') return `${o.ename ?? 'Error'}: ${o.evalue ?? ''}`;
    if (o.output_type === 'error') return `${o.ename ?? 'Error'}: ${o.evalue ?? ''}`;
    const data = o.data;
    if (!data) return '';
    if (data['text/plain'] !== undefined) return join(data['text/plain']);
    const img = Object.keys(data).find((k) => k.startsWith('image/'));
    return img ? `[image output: ${img}, not read]` : `[output: ${Object.keys(data)[0] ?? 'empty'}]`;
}

async function run(ctx: Ctx, describeOnly: boolean): Promise<void> {
    const { cells } = parse(ctx);
    const o = outline(cells);
    if (o.length) ctx.structure.outline = o;
    ctx.cover('markdown and code cells', 'yes');
    ctx.cover('text outputs', 'yes');
    ctx.cover('image and HTML outputs', 'no');
    ctx.cover('cell metadata and attachments', 'no');
    if (describeOnly) return;
    const range = ctx.selector.rows;
    const first = Math.max(1, range?.[0] ?? 1);
    const last = Math.min(cells.length, range?.[1] ?? cells.length);
    const lang = String(ctx.metadata.language ?? '');
    for (let n = first; n <= last && !ctx.sink.full; n++) {
        ctx.check();
        const c = cells[n - 1];
        const kind = c.cell_type ?? 'unknown';
        ctx.sink.line(`--- cell ${n} (${kind}${c.execution_count ? `, run ${c.execution_count}` : ''}) ---`);
        const src = join(c.source ?? c.input);
        ctx.sink.line(kind === 'code' ? `\`\`\`${lang}\n${src}\n\`\`\`` : kind === 'heading' ? `${'#'.repeat(Math.min(6, c.level ?? 1))} ${src}` : src);
        for (const out of (c.outputs ?? []).slice(0, 50)) {
            const text = renderOutput(out).replace(ANSI, '');
            if (!text) continue;
            ctx.sink.line(`[output]\n${text.length > MAX_OUTPUT_CHARS ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n... output cut` : text}`);
        }
        ctx.sink.line();
    }
    if (ctx.sink.truncated) ctx.more('Output stopped before the last cell. Use the rows selector (cell numbers) to continue.');
}

export const notebookExtractor: Extractor = {
    describe: (ctx) => run(ctx, true),
    read: (ctx) => run(ctx, false),
};
