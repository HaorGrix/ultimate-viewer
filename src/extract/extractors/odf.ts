import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { mdTable } from '../tables';
import type { OutlineItem, TableInfo } from '../types';
import { type XNode, child, findAll, findFirst, textOf } from '../xml';
import { openPackage, readCoreProperties, readXml } from './officePackage';
import type { Extractor } from './types';

const MAX_DEPTH = 64;

interface State {
    ctx: Ctx;
    outline: OutlineItem[];
    tables: TableInfo[];
    paragraphs: number;
    comments: number;
}

function inline(node: XNode, st: State, depth: number): string {
    if (depth > MAX_DEPTH) return '';
    let out = '';
    for (const c of node.content) {
        if (typeof c === 'string') { out += c; continue; }
        switch (c.name) {
            case 's': out += ' '.repeat(Math.min(200, Number(c.attrs.c ?? '1') || 1)); break;
            case 'tab': out += '\t'; break;
            case 'line-break': out += '\n'; break;
            case 'note': {
                const body = child(c, 'note-body');
                const t = body ? findAll(body, 'p', 50).map((p) => inline(p, st, depth + 1)).join(' ').trim() : '';
                if (t) out += `[^note: ${t}]`;
                break;
            }
            case 'annotation': {
                if (st.ctx.includeComments) {
                    const creator = child(c, 'creator');
                    const author = creator ? textOf(creator).trim() : 'unknown';
                    const t = c.children.filter((x) => x.name === 'p').map((p) => inline(p, st, depth + 1)).join(' ').trim();
                    if (t) { out += `[comment by ${author}: ${t}]`; st.comments++; }
                }
                break;
            }
            case 'frame': {
                const boxText = findAll(c, 'p', 100).map((p) => inline(p, st, depth + 1)).filter((t) => t.trim()).join(' / ');
                if (boxText) out += `[text box: ${boxText}]`;
                else {
                    const alt = (child(c, 'desc') ? textOf(child(c, 'desc') as XNode) : child(c, 'title') ? textOf(child(c, 'title') as XNode) : '').trim();
                    if (alt) out += `[image: ${alt}]`;
                }
                break;
            }
            case 'a': {
                const t = inline(c, st, depth + 1);
                out += c.attrs.href && /^(https?:|mailto:)/i.test(c.attrs.href) && t.trim() ? `[${t}](${c.attrs.href})` : t;
                break;
            }
            case 'bookmark': case 'bookmark-start': case 'bookmark-end': case 'change': case 'change-start': case 'change-end': case 'creator': case 'date': case 'tracked-changes': break;
            default: out += inline(c, st, depth + 1);
        }
    }
    return out;
}

function block(node: XNode, st: State, lines: string[], depth: number, listDepth: number): void {
    if (depth > MAX_DEPTH) return;
    for (const c of node.children) {
        switch (c.name) {
            case 'h': {
                const level = Math.min(6, Number(c.attrs['outline-level'] ?? '1') || 1);
                const t = inline(c, st, 0).trim();
                st.paragraphs++;
                if (t) { lines.push(`${'#'.repeat(level)} ${t}`); st.outline.push({ level, title: t.slice(0, 200), target: st.paragraphs }); }
                break;
            }
            case 'p': {
                st.paragraphs++;
                const t = inline(c, st, 0);
                if (t.trim() || listDepth === 0) lines.push(t);
                break;
            }
            case 'list': block(c, st, lines, depth + 1, listDepth + 1); break;
            case 'list-item': case 'list-header': {
                const sub: string[] = [];
                block(c, st, sub, depth + 1, listDepth);
                sub.forEach((l, i) => lines.push(i === 0 ? `${'  '.repeat(Math.max(0, listDepth - 1))}- ${l.replace(/^\s*-\s/, '')}` : l));
                break;
            }
            case 'table': {
                const rows: string[][] = [];
                for (const tr of findAll(c, 'table-row', st.ctx.limits.maxTableRows)) {
                    const row: string[] = [];
                    for (const tc of tr.children) {
                        if (tc.name !== 'table-cell' && tc.name !== 'covered-table-cell') continue;
                        const sub: string[] = [];
                        if (tc.name === 'table-cell') block(tc, st, sub, depth + 1, 1);
                        row.push(sub.join(' ').trim());
                        const rep = Math.min(50, Number(tc.attrs['number-columns-repeated'] ?? '1') || 1);
                        for (let k = 1; k < rep; k++) row.push('');
                    }
                    rows.push(row);
                }
                st.tables.push({ index: st.tables.length, name: c.attrs.name ?? `Table ${st.tables.length + 1}`, rows: rows.length, columns: Math.max(0, ...rows.map((r) => r.length)) });
                if (st.ctx.selector.table === undefined || st.ctx.selector.table === st.tables.length - 1) lines.push(...mdTable(rows), '');
                break;
            }
            case 'tracked-changes': case 'sequence-decls': case 'variable-decls': case 'user-field-decls': break;
            default: block(c, st, lines, depth + 1, listDepth);
        }
    }
}

function assertNotEncrypted(manifest: XNode | undefined): void {
    if (manifest && findFirst(manifest, 'encryption-data')) throw new ExtractFault('password-required', 'The OpenDocument file is encrypted. Passwords are never tried.');
}

async function readOdt(ctx: Ctx): Promise<void> {
    const pkg = openPackage(ctx, 'OpenDocument');
    assertNotEncrypted(readXml(ctx, pkg, 'META-INF/manifest.xml'));
    const content = readXml(ctx, pkg, 'content.xml');
    if (!content) throw new ExtractFault('corrupt', 'The OpenDocument file has no content.xml.');
    const st: State = { ctx, outline: [], tables: [], paragraphs: 0, comments: 0 };
    const lines: string[] = [];
    const text = findFirst(content, 'text');
    if (!text) throw new ExtractFault('corrupt', 'The OpenDocument text file has no text body.');
    block(text, st, lines, 0, 0);
    const meta = readXml(ctx, pkg, 'meta.xml');
    if (meta) {
        for (const [tag, key] of [['title', 'title'], ['creator', 'author'], ['subject', 'subject'], ['creation-date', 'created'], ['date', 'modified']] as const) {
            const n = findFirst(meta, tag);
            if (n) ctx.meta(key, textOf(n).trim());
        }
    } else readCoreProperties(ctx, pkg);
    const styles = readXml(ctx, pkg, 'styles.xml');
    const hf = new Set<string>();
    if (styles) {
        for (const tag of ['header', 'footer', 'header-left', 'footer-left']) {
            for (const h of findAll(styles, tag, 20)) for (const p of findAll(h, 'p', 50)) { const t = inline(p, st, 0).trim(); if (t) hf.add(`${tag.startsWith('header') ? 'header' : 'footer'}: ${t}`); }
        }
    }
    if (hf.size) lines.push('', '=== Headers and footers ===', ...hf);
    const deleted = findAll(content, 'deletion', 500);
    if (ctx.includeComments && deleted.length) {
        lines.push('', '=== Tracked deletions ===');
        for (const d of deleted) { const t = findAll(d, 'p', 20).map((p) => inline(p, st, 0)).join(' ').trim(); if (t) lines.push(`{-${t}-}`); }
    }
    ctx.structure.tables = st.tables;
    if (st.outline.length) ctx.structure.outline = st.outline;
    ctx.meta('paragraphs', st.paragraphs);
    for (const l of lines) if (!ctx.sink.line(l)) break;
    ctx.cover('headings and lists', 'yes');
    ctx.cover('tables', 'yes');
    ctx.cover('headers and footers', 'yes');
    ctx.cover('footnotes', 'yes');
    ctx.cover('comments', ctx.includeComments ? 'yes' : 'no');
    ctx.cover('tracked changes', ctx.includeComments ? 'partial' : 'no');
    ctx.cover('text boxes', 'yes');
    ctx.cover('embedded images', 'partial');
}

async function readOdp(ctx: Ctx): Promise<void> {
    const pkg = openPackage(ctx, 'OpenDocument');
    assertNotEncrypted(readXml(ctx, pkg, 'META-INF/manifest.xml'));
    const content = readXml(ctx, pkg, 'content.xml');
    const body = content ? findFirst(content, 'presentation') : undefined;
    if (!body) throw new ExtractFault('corrupt', 'The OpenDocument presentation has no slides.');
    const pages = body.children.filter((c) => c.name === 'page');
    ctx.structure.slides = pages.length;
    ctx.meta('slides', pages.length);
    const st: State = { ctx, outline: [], tables: [], paragraphs: 0, comments: 0 };
    const sel = ctx.selector.slides;
    const first = Math.max(1, sel ? sel[0] : 1);
    const last = Math.min(pages.length, sel ? sel[1] : pages.length, first + ctx.limits.maxSlides - 1);
    for (let n = first; n <= last && !ctx.sink.full; n++) {
        ctx.check();
        const page = pages[n - 1];
        const lines: string[] = [];
        block(page, st, lines, 0, 0);
        const notes = findFirst(page, 'notes');
        ctx.sink.line(`--- slide ${n} of ${pages.length}${page.attrs.name ? `: ${page.attrs.name}` : ''} ---`);
        for (const l of lines) if (!ctx.sink.line(l)) break;
        if (notes) { const t = findAll(notes, 'p', 100).map((p) => inline(p, st, 0)).join(' ').trim(); if (t) ctx.sink.line(`[notes] ${t}`); }
        ctx.sink.line();
        st.outline.push({ level: 1, title: page.attrs.name ?? `Slide ${n}`, target: n });
    }
    if (last < pages.length && !sel) ctx.more(`Output stopped at slide ${last}. Continue with slides ${last + 1}-${pages.length}.`);
    ctx.structure.outline = st.outline;
    readCoreProperties(ctx, pkg);
    ctx.cover('slide text', 'yes');
    ctx.cover('speaker notes', 'yes');
    ctx.cover('tables', 'yes');
    ctx.cover('comments', ctx.includeComments ? 'yes' : 'no');
    ctx.cover('images and charts', 'no');
}

export const odtExtractor: Extractor = { describe: readOdt, read: readOdt };
export const odpExtractor: Extractor = { describe: readOdp, read: readOdp };
