import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { mdTable } from '../tables';
import type { OutlineItem } from '../types';
import { type XNode, child, findAll, findFirst, textOf } from '../xml';
import { entryNames, naturalCompare, openPackage, readCoreProperties, readRels, readXml, resolveTarget } from './officePackage';
import type { Extractor } from './types';

const MAX_SHAPE_DEPTH = 24;

function paragraphs(txBody: XNode): string[] {
    const out: string[] = [];
    for (const p of txBody.children) {
        if (p.name !== 'p') continue;
        let text = '';
        for (const r of p.children) {
            if (r.name === 'r' || r.name === 'fld') text += textOf(child(r, 't') ?? r);
            else if (r.name === 'br') text += '\n';
        }
        if (text.trim() === '') continue;
        const pPr = child(p, 'pPr');
        const level = Math.min(8, Number(pPr?.attrs.lvl ?? '0') || 0);
        const bullet = pPr && (child(pPr, 'buChar') || child(pPr, 'buAutoNum'));
        out.push(`${bullet ? `${'  '.repeat(level)}- ` : ''}${text.trim()}`);
    }
    return out;
}

function placeholderType(sp: XNode): string {
    return findFirst(sp, 'ph')?.attrs.type ?? '';
}

interface SlideOut {
    title: string;
    lines: string[];
    images: number;
}

function walkShapes(tree: XNode, out: SlideOut, depth: number): void {
    if (depth > MAX_SHAPE_DEPTH) return;
    for (const s of tree.children) {
        if (s.name === 'sp') {
            const body = child(s, 'txBody');
            const type = placeholderType(s);
            if (type === 'sldNum' || type === 'dt' || type === 'ftr') continue;
            const lines = body ? paragraphs(body) : [];
            if ((type === 'title' || type === 'ctrTitle') && lines.length && !out.title) out.title = lines.join(' ');
            else out.lines.push(...lines);
            const alt = (findFirst(s, 'cNvPr')?.attrs.descr ?? '').trim();
            if (alt && lines.length === 0) { out.lines.push(`[shape: ${alt}]`); }
        } else if (s.name === 'grpSp') {
            walkShapes(s, out, depth + 1);
        } else if (s.name === 'graphicFrame') {
            const tbl = findFirst(s, 'tbl');
            if (tbl) {
                const rows = tbl.children.filter((r) => r.name === 'tr').map((tr) => tr.children.filter((c) => c.name === 'tc').map((tc) => (child(tc, 'txBody') ? paragraphs(child(tc, 'txBody') as XNode).join(' ') : '')));
                out.lines.push(...mdTable(rows));
            }
            const alt = (findFirst(s, 'cNvPr')?.attrs.descr ?? '').trim();
            if (alt && !tbl) out.lines.push(`[graphic: ${alt}]`);
        } else if (s.name === 'pic') {
            const alt = (findFirst(s, 'cNvPr')?.attrs.descr ?? '').trim();
            if (alt) { out.lines.push(`[image: ${alt}]`); out.images++; }
        }
    }
}

async function readPptx(ctx: Ctx): Promise<void> {
    const pkg = openPackage(ctx, 'PowerPoint');
    readCoreProperties(ctx, pkg);
    let slideNames: string[] = [];
    const pres = readXml(ctx, pkg, 'ppt/presentation.xml');
    const presRels = readRels(ctx, pkg, 'ppt/_rels/presentation.xml.rels');
    if (pres) {
        for (const id of findAll(pres, 'sldId', 20000)) {
            const rel = id.attrs.id ? presRels.get(id.attrs.id) : undefined;
            if (rel) slideNames.push(resolveTarget('ppt', rel.target));
        }
    }
    if (slideNames.length === 0) slideNames = entryNames(pkg, /^ppt\/slides\/slide\d+\.xml$/).sort(naturalCompare);
    if (slideNames.length === 0) throw new ExtractFault('corrupt', 'The presentation has no slides.');
    const total = slideNames.length;
    ctx.structure.slides = total;
    ctx.meta('slides', total);
    const sel = ctx.selector.slides;
    const first = Math.max(1, sel ? sel[0] : 1);
    const hardLast = Math.min(total, sel ? sel[1] : total);
    const last = Math.min(hardLast, first + ctx.limits.maxSlides - 1);
    const outline: OutlineItem[] = [];
    let notesCount = 0;
    let commentCount = 0;
    let imageAlts = 0;
    for (let n = first; n <= last; n++) {
        ctx.check();
        const name = slideNames[n - 1];
        const slide = readXml(ctx, pkg, name);
        if (!slide) { ctx.warn(`Slide ${n} (${name}) is missing from the package.`); continue; }
        const out: SlideOut = { title: '', lines: [], images: 0 };
        const tree = findFirst(slide, 'spTree');
        if (tree) walkShapes(tree, out, 0);
        imageAlts += out.images;
        const hidden = findFirst(slide, 'sld')?.attrs.show === '0';
        const dir = name.slice(0, name.lastIndexOf('/'));
        const rels = readRels(ctx, pkg, `${dir}/_rels/${name.split('/').pop()}.rels`);
        const extra: string[] = [];
        for (const rel of rels.values()) {
            if (rel.external) continue;
            const target = resolveTarget(dir, rel.target);
            if (/notesSlide$/.test(rel.type)) {
                const notes = readXml(ctx, pkg, target);
                const tree2 = notes ? findFirst(notes, 'spTree') : undefined;
                if (tree2) {
                    const lines: string[] = [];
                    for (const sp of findAll(tree2, 'sp', 200)) {
                        const type = placeholderType(sp);
                        const body = child(sp, 'txBody');
                        if (body && (type === 'body' || type === '')) lines.push(...paragraphs(body));
                    }
                    if (lines.length) { extra.push(`[notes] ${lines.join(' ')}`); notesCount++; }
                }
            } else if (ctx.includeComments && /comments$/i.test(rel.type)) {
                const cm = readXml(ctx, pkg, target);
                if (cm) for (const c of findAll(cm, 'cm', 500)) {
                    const t = (child(c, 'text') ? textOf(child(c, 'text') as XNode) : textOf(child(c, 'txBody') ?? c)).trim();
                    if (t) { extra.push(`[comment] ${t}`); commentCount++; }
                }
            }
        }
        if (out.title) outline.push({ level: 1, title: out.title, target: n });
        ctx.sink.line(`--- slide ${n} of ${total}${hidden ? ' (hidden)' : ''} ---`);
        if (out.title) ctx.sink.line(`# ${out.title}`);
        for (const l of out.lines) if (!ctx.sink.line(l)) break;
        for (const l of extra) if (!ctx.sink.line(l)) break;
        ctx.sink.line();
        if (ctx.sink.full && n < hardLast) { ctx.more(`Output stopped at slide ${n}. Continue with slides ${n + 1}-${hardLast}.`); break; }
    }
    if (last < hardLast) ctx.more(`Only ${ctx.limits.maxSlides} slides are read per call; ask for slides ${last + 1}-${hardLast} next.`);
    if (outline.length) ctx.structure.outline = outline;
    ctx.meta('slidesWithNotes', notesCount);
    ctx.meta('comments', commentCount);
    ctx.cover('slide text', 'yes');
    ctx.cover('speaker notes', 'yes');
    ctx.cover('tables', 'yes');
    ctx.cover('alt text', imageAlts > 0 ? 'yes' : 'partial');
    ctx.cover('comments', ctx.includeComments ? 'yes' : 'no');
    ctx.cover('hidden slides marked', 'yes');
    ctx.cover('charts, SmartArt, images', 'no');
}

export const pptxExtractor: Extractor = { describe: readPptx, read: readPptx };
