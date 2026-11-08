import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { mdTable } from '../tables';
import type { OutlineItem, TableInfo } from '../types';
import { type XNode, child, findAll, findFirst } from '../xml';
import { type OpenPackage, type Relationship, entryNames, openPackage, readCoreProperties, readRels, readXml, resolveTarget } from './officePackage';
import type { Extractor } from './types';

interface StyleInfo {
    name: string;
    outline?: number;
}

interface NumLevel {
    bullet: boolean;
}

interface State {
    ctx: Ctx;
    rels: Map<string, Relationship>;
    styles: Map<string, StyleInfo>;
    levels: Map<string, NumLevel>;
    numToAbstract: Map<string, string>;
    counters: Map<string, number[]>;
    tables: TableInfo[];
    outline: OutlineItem[];
    comments: string[];
    paragraphs: number;
    imageAlts: number;
    commentIds: Set<string>;
}

function attrOf(n: XNode | undefined, name: string): string | undefined {
    return n?.attrs[name];
}

function loadStyles(ctx: Ctx, pkg: OpenPackage): Map<string, StyleInfo> {
    const out = new Map<string, StyleInfo>();
    const root = readXml(ctx, pkg, 'word/styles.xml');
    if (!root) return out;
    for (const s of findAll(root, 'style', 5000)) {
        const id = s.attrs.styleId;
        if (!id) continue;
        const outline = attrOf(findFirst(s, 'outlineLvl'), 'val');
        out.set(id, { name: (attrOf(child(s, 'name'), 'val') ?? id).toLowerCase(), ...(outline !== undefined ? { outline: Number(outline) } : {}) });
    }
    return out;
}

function loadNumbering(ctx: Ctx, pkg: OpenPackage, st: State): void {
    const root = readXml(ctx, pkg, 'word/numbering.xml');
    if (!root) return;
    for (const a of findAll(root, 'abstractNum', 2000)) {
        const id = a.attrs.abstractNumId;
        for (const lvl of a.children.filter((c) => c.name === 'lvl')) {
            const fmt = attrOf(child(lvl, 'numFmt'), 'val') ?? 'decimal';
            st.levels.set(`${id}:${lvl.attrs.ilvl ?? '0'}`, { bullet: fmt === 'bullet' || fmt === 'none' });
        }
    }
    for (const n of findAll(root, 'num', 5000)) {
        const abs = attrOf(child(n, 'abstractNumId'), 'val');
        if (n.attrs.numId && abs) st.numToAbstract.set(n.attrs.numId, abs);
    }
}

function headingLevel(p: XNode, st: State): number {
    const pPr = child(p, 'pPr');
    if (!pPr) return 0;
    const styleId = attrOf(child(pPr, 'pStyle'), 'val');
    const info = styleId ? st.styles.get(styleId) : undefined;
    const name = info?.name ?? styleId?.toLowerCase() ?? '';
    const m = /^heading\s*(\d)$/.exec(name);
    if (m) return Math.min(6, Number(m[1]));
    if (name === 'title') return 1;
    if (name === 'subtitle') return 2;
    const lvl = attrOf(child(pPr, 'outlineLvl'), 'val') ?? (info?.outline !== undefined ? String(info.outline) : undefined);
    if (lvl !== undefined && Number(lvl) < 9) return Math.min(6, Number(lvl) + 1);
    return 0;
}

function listMarker(p: XNode, st: State): string {
    const numPr = child(child(p, 'pPr') ?? p, 'numPr');
    if (!numPr || !child(p, 'pPr')) return '';
    const numId = attrOf(child(numPr, 'numId'), 'val');
    if (!numId || numId === '0') return '';
    const ilvl = Math.min(8, Number(attrOf(child(numPr, 'ilvl'), 'val') ?? '0') || 0);
    const abs = st.numToAbstract.get(numId) ?? numId;
    const level = st.levels.get(`${abs}:${ilvl}`);
    const indent = '  '.repeat(ilvl);
    if (!level || level.bullet) return `${indent}- `;
    const counters = st.counters.get(numId) ?? [];
    counters[ilvl] = (counters[ilvl] ?? 0) + 1;
    counters.length = ilvl + 1;
    st.counters.set(numId, counters);
    return `${indent}${counters[ilvl]}. `;
}

const MAX_RECURSION = 64;

/** Text of the inline children of a paragraph (or hyperlink, insertion...). `mode` tracks tracked-change context. */
function inline(node: XNode, st: State, mode: 'normal' | 'ins' | 'del', depth: number): string {
    if (depth > MAX_RECURSION) return '';
    const { ctx } = st;
    let out = '';
    for (const c of node.children) {
        switch (c.name) {
            case 'r': out += run(c, st, mode, depth + 1); break;
            case 'hyperlink': {
                const text = inline(c, st, mode, depth + 1);
                const rel = c.attrs.id ? st.rels.get(c.attrs.id) : undefined;
                out += rel?.external && /^(https?:|mailto:)/i.test(rel.target) && text.trim() ? `[${text}](${rel.target})` : text;
                break;
            }
            case 'ins': case 'moveTo': {
                const text = inline(c, st, 'ins', depth + 1);
                out += ctx.includeComments && text ? `{+${text}+}` : text;
                break;
            }
            case 'del': case 'moveFrom': {
                const text = inline(c, st, 'del', depth + 1);
                out += ctx.includeComments && text ? `{-${text}-}` : '';
                break;
            }
            case 'sdt': case 'smartTag': case 'fldSimple': case 'customXml': case 'sdtContent': case 'dir': case 'bdo':
                out += inline(c.name === 'sdt' ? (child(c, 'sdtContent') ?? c) : c, st, mode, depth + 1);
                break;
            case 'commentRangeStart': case 'commentRangeEnd': case 'bookmarkStart': case 'bookmarkEnd': case 'proofErr': case 'pPr': break;
            default: break;
        }
    }
    return out;
}

function run(r: XNode, st: State, mode: 'normal' | 'ins' | 'del', depth: number): string {
    let out = '';
    for (const c of r.children) {
        switch (c.name) {
            case 't': out += c.text; break;
            case 'delText': out += c.text; break;
            case 'tab': out += '\t'; break;
            case 'br': case 'cr': out += c.attrs.type === 'page' ? '\n[page break]\n' : '\n'; break;
            case 'noBreakHyphen': out += '-'; break;
            case 'sym': out += c.attrs.char ? '�' : ''; break;
            case 'commentReference':
                if (st.ctx.includeComments && c.attrs.id) { out += `[comment ${c.attrs.id}]`; st.commentIds.add(c.attrs.id); }
                break;
            case 'footnoteReference': out += `[^fn${c.attrs.id}]`; break;
            case 'endnoteReference': out += `[^en${c.attrs.id}]`; break;
            case 'AlternateContent': {
                const choice = child(c, 'Choice') ?? child(c, 'Fallback');
                if (choice) out += run(choice, st, mode, depth + 1);
                break;
            }
            case 'drawing': case 'pict': case 'object': out += drawing(c, st, depth + 1); break;
            default: break;
        }
    }
    return out;
}

function drawing(node: XNode, st: State, depth: number): string {
    let out = '';
    const boxes = findAll(node, 'txbxContent', 200);
    for (const box of boxes) {
        const text = box.children.filter((c) => c.name === 'p').map((p) => inline(p, st, 'normal', depth + 1)).filter((t) => t.trim()).join(' / ');
        if (text) out += `[text box: ${text}]`;
    }
    if (boxes.length === 0) {
        const props = findFirst(node, 'docPr');
        const alt = (props?.attrs.descr || props?.attrs.title || '').trim();
        if (alt) { out += `[image: ${alt}]`; st.imageAlts++; }
    }
    return out;
}

function paragraphLine(p: XNode, st: State, plain: boolean): string {
    const text = inline(p, st, 'normal', 0);
    st.paragraphs++;
    if (plain) return text;
    const level = headingLevel(p, st);
    if (level > 0 && text.trim()) {
        st.outline.push({ level, title: text.trim().replace(/\s+/g, ' ').slice(0, 200), target: st.paragraphs });
        return `${'#'.repeat(level)} ${text.trim()}`;
    }
    return `${listMarker(p, st)}${text}`;
}

function cellText(tc: XNode, st: State, depth: number): string {
    const parts: string[] = [];
    for (const c of tc.children) {
        if (c.name === 'p') { const t = inline(c, st, 'normal', depth).trim(); if (t) parts.push(t); } else if (c.name === 'tbl' && depth < 8) parts.push(tableRows(c, st, depth + 1).map((r) => r.join(' ; ')).join(' / '));
    }
    return parts.join(' ');
}

function tableRows(tbl: XNode, st: State, depth: number): string[][] {
    const rows: string[][] = [];
    for (const tr of tbl.children) {
        if (tr.name !== 'tr') continue;
        if (rows.length >= st.ctx.limits.maxTableRows) { st.ctx.more(`A table is cut at ${st.ctx.limits.maxTableRows} rows.`); break; }
        const row: string[] = [];
        for (const tc of tr.children) {
            if (tc.name !== 'tc') continue;
            const pr = child(tc, 'tcPr');
            const vm = child(pr ?? tc, 'vMerge');
            const text = pr && vm && !vm.attrs.val ? '' : cellText(tc, st, depth);
            const span = Math.min(50, Number(attrOf(pr && child(pr, 'gridSpan'), 'val') ?? '1') || 1);
            row.push(text);
            for (let k = 1; k < span; k++) row.push('');
        }
        rows.push(row);
    }
    return rows;
}

function renderTable(tbl: XNode, st: State, sinkLines: string[]): void {
    const rows = tableRows(tbl, st, 0);
    const info: TableInfo = { index: st.tables.length, name: `Table ${st.tables.length + 1}`, rows: rows.length, columns: Math.max(0, ...rows.map((r) => r.length)) };
    st.tables.push(info);
    const range = st.ctx.selector.rows;
    const wanted = st.ctx.selector.table === info.index;
    const shown = wanted && range ? rows.slice(Math.max(0, range[0] - 1), range[1]) : rows;
    if (st.ctx.selector.table !== undefined && !wanted) return;
    sinkLines.push(...mdTable(shown), '');
}

function partParagraphs(root: XNode, st: State): string[] {
    const out: string[] = [];
    const body = findAll(root, 'p', 20000);
    for (const p of body) {
        const t = inline(p, st, 'normal', 0).trim();
        if (t) out.push(t);
    }
    return out;
}

async function readDocx(ctx: Ctx): Promise<void> {
    const pkg = openPackage(ctx, 'Word');
    const rootRels = readRels(ctx, pkg, '_rels/.rels');
    const mainRel = [...rootRels.values()].find((r) => /officeDocument$/.test(r.type));
    const mainName = mainRel ? resolveTarget('', mainRel.target) : 'word/document.xml';
    const doc = readXml(ctx, pkg, mainName);
    if (!doc) throw new ExtractFault('corrupt', 'The Word package has no main document part.');
    const body = child(doc, 'document') ? child(child(doc, 'document') as XNode, 'body') : findFirst(doc, 'body');
    if (!body) throw new ExtractFault('corrupt', 'The Word document has no body.');
    const dir = mainName.includes('/') ? mainName.slice(0, mainName.lastIndexOf('/')) : '';
    const st: State = {
        ctx, rels: readRels(ctx, pkg, `${dir ? `${dir}/` : ''}_rels/${mainName.split('/').pop()}.rels`), styles: loadStyles(ctx, pkg),
        levels: new Map(), numToAbstract: new Map(), counters: new Map(), tables: [], outline: [], comments: [], paragraphs: 0, imageAlts: 0, commentIds: new Set(),
    };
    loadNumbering(ctx, pkg, st);
    readCoreProperties(ctx, pkg);

    const lines: string[] = [];
    let blocks = 0;
    for (const c of body.children) {
        ctx.check();
        if (++blocks > 2_000_000) { ctx.more('The body has more than 2 million blocks; the rest is not read.'); break; }
        if (c.name === 'p') {
            const line = paragraphLine(c, st, false);
            if (ctx.selector.table === undefined) lines.push(line);
        } else if (c.name === 'tbl') {
            renderTable(c, st, lines);
        } else if (c.name === 'sdt') {
            for (const p of findAll(child(c, 'sdtContent') ?? c, 'p', 5000)) if (ctx.selector.table === undefined) lines.push(paragraphLine(p, st, false));
        }
        if (lines.length > 4_000_000) break;
    }

    // Extras: headers, footers, footnotes, endnotes, comments.
    const extras: string[] = [];
    const hf = new Set<string>();
    for (const kind of ['header', 'footer']) {
        for (const name of entryNames(pkg, new RegExp(`^word/${kind}\\d*\\.xml$`))) {
            const root = readXml(ctx, pkg, name);
            if (!root) continue;
            for (const t of partParagraphs(root, st)) hf.add(`${kind}: ${t}`);
        }
    }
    if (hf.size) extras.push('=== Headers and footers ===', ...hf, '');
    for (const [file, label, key] of [['word/footnotes.xml', 'Footnotes', 'fn'], ['word/endnotes.xml', 'Endnotes', 'en']] as const) {
        const root = readXml(ctx, pkg, file);
        if (!root) continue;
        const notes = findAll(root, label === 'Footnotes' ? 'footnote' : 'endnote', 5000).filter((n) => !n.attrs.type || n.attrs.type === 'normal');
        const rendered = notes.map((n) => `[^${key}${n.attrs.id}]: ${partParagraphs(n, st).join(' ')}`).filter((l) => !/: $/.test(l));
        if (rendered.length) extras.push(`=== ${label} ===`, ...rendered, '');
    }
    let commentCount = 0;
    const commentsRoot = readXml(ctx, pkg, 'word/comments.xml');
    if (commentsRoot) {
        const all = findAll(commentsRoot, 'comment', 20000);
        commentCount = all.length;
        if (ctx.includeComments && all.length) {
            extras.push('=== Comments ===');
            for (const cm of all) extras.push(`[comment ${cm.attrs.id}] ${cm.attrs.author ?? 'unknown'}${cm.attrs.date ? `, ${cm.attrs.date}` : ''}: ${partParagraphs(cm, st).join(' ')}`);
            extras.push('');
        }
    }
    if (ctx.selector.table === undefined) lines.push('', ...extras);

    ctx.structure.tables = st.tables;
    if (st.outline.length) ctx.structure.outline = st.outline;
    ctx.meta('paragraphs', st.paragraphs);
    ctx.meta('tables', st.tables.length);
    ctx.meta('comments', commentCount);
    if (ctx.selector.table !== undefined && ctx.selector.table >= st.tables.length) ctx.warn(`The document has ${st.tables.length} table(s); table ${ctx.selector.table} does not exist.`);
    for (const l of lines) if (!ctx.sink.line(l)) break;
    ctx.cover('headings and lists', 'yes');
    ctx.cover('tables', 'yes');
    ctx.cover('headers and footers', 'yes');
    ctx.cover('footnotes and endnotes', 'yes');
    ctx.cover('comments', ctx.includeComments ? 'yes' : 'no');
    ctx.cover('tracked changes', ctx.includeComments ? 'yes' : 'no');
    ctx.cover('text boxes', 'yes');
    ctx.cover('hyperlinks', 'yes');
    ctx.cover('embedded images', st.imageAlts > 0 ? 'partial' : 'no');
    ctx.cover('equations and charts', 'no');
}

export const docxExtractor: Extractor = { describe: readDocx, read: readDocx };
