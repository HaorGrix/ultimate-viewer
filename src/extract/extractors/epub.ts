import { decodeText } from '../bytes';
import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { findAll, findFirst, textOf } from '../xml';
import { htmlToText } from './html';
import { openPackage, readXml, resolveTarget } from './officePackage';
import type { Extractor } from './types';

interface Chapter {
    href: string;
    name: string;
}

function chapters(ctx: Ctx, pkg: ReturnType<typeof openPackage>): { list: Chapter[]; opfDir: string; opfRoot: NonNullable<ReturnType<typeof readXml>> } {
    const container = readXml(ctx, pkg, 'META-INF/container.xml');
    const full = container ? findFirst(container, 'rootfile')?.attrs['full-path'] : undefined;
    if (!full) throw new ExtractFault('corrupt', 'The EPUB has no package document (META-INF/container.xml is missing or empty).');
    const opf = readXml(ctx, pkg, full);
    if (!opf) throw new ExtractFault('corrupt', `The EPUB package document ${full} is missing.`);
    const opfDir = full.includes('/') ? full.slice(0, full.lastIndexOf('/')) : '';
    const manifest = new Map<string, string>();
    for (const item of findAll(opf, 'item', 50000)) if (item.attrs.id && item.attrs.href) manifest.set(item.attrs.id, item.attrs.href);
    const list: Chapter[] = [];
    for (const ref of findAll(opf, 'itemref', 50000)) {
        const href = ref.attrs.idref ? manifest.get(ref.attrs.idref) : undefined;
        if (href) list.push({ href: resolveTarget(opfDir, decodeURIComponent(href.split('#')[0])), name: href });
    }
    if (list.length === 0) throw new ExtractFault('corrupt', 'The EPUB has an empty reading order.');
    return { list, opfDir, opfRoot: opf };
}

function metadata(ctx: Ctx, opf: NonNullable<ReturnType<typeof readXml>>): void {
    for (const [tag, key] of [['title', 'title'], ['creator', 'author'], ['language', 'language'], ['publisher', 'publisher'], ['date', 'date'], ['identifier', 'identifier']] as const) {
        const n = findFirst(opf, tag);
        if (n) ctx.meta(key, textOf(n).trim());
    }
}

async function readEpub(ctx: Ctx, describeOnly: boolean): Promise<void> {
    const pkg = openPackage(ctx, 'EPUB');
    const { list, opfRoot } = chapters(ctx, pkg);
    metadata(ctx, opfRoot);
    ctx.structure.chapters = list.map((c) => c.name);
    ctx.meta('chapters', list.length);
    ctx.cover('chapter text', 'yes');
    ctx.cover('images', 'no');
    ctx.cover('table of contents', 'no');
    if (describeOnly) return;
    const sel = ctx.selector.pages;
    const first = Math.max(1, sel ? sel[0] : 1);
    const last = Math.min(list.length, sel ? sel[1] : list.length);
    let n = first;
    for (; n <= last && !ctx.sink.full; n++) {
        ctx.check();
        const chapter = list[n - 1];
        const entry = pkg.zip.find(chapter.href);
        if (!entry) { ctx.warn(`Chapter ${n} (${chapter.href}) is listed but missing from the package.`); continue; }
        const html = decodeText(pkg.zip.read(entry, ctx.limits.maxEntryBytes)).text;
        const r = htmlToText(html, ctx.sink.cap);
        if (r.hiddenSkipped) ctx.warn(`Chapter ${n}: ${r.hiddenSkipped} hidden element(s) were dropped.`);
        ctx.sink.line(`=== Chapter ${n} of ${list.length}: ${r.title || chapter.name} ===`);
        ctx.sink.line(r.text);
        ctx.sink.line();
    }
    if (ctx.sink.truncated && n <= last) ctx.more(`Output stopped in chapter ${n - 1}. Continue with chapters ${n}-${last} (pages selector).`);
}

export const epubExtractor: Extractor = {
    describe: (ctx) => readEpub(ctx, true),
    read: (ctx) => readEpub(ctx, false),
};
