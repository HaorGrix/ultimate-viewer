import type { Ctx } from '../context';
import { ExtractFault } from '../errors';
import { type PdfDocument, type PdfOutlineItem, type PdfPage, type PdfTextItem, loadPdfJs } from '../libs';
import type { OutlineItem } from '../types';
import type { Extractor } from './types';

const MAX_OUTLINE_ITEMS = 500;
const SAMPLE_PAGES = 3;

interface OpenPdf {
    doc: PdfDocument;
    close(): Promise<void>;
}

async function openPdf(ctx: Ctx): Promise<OpenPdf> {
    const pdfjs = await loadPdfJs(ctx.libDir);
    // pdf.js takes ownership of the buffer it is given, so it gets a copy.
    const task = pdfjs.getDocument({
        data: new Uint8Array(ctx.bytes),
        isEvalSupported: false,
        useSystemFonts: false,
        disableFontFace: true,
        enableXfa: false,
        useWorkerFetch: false,
        verbosity: 0,
        stopAtErrors: false,
        maxImageSize: 1,
    });
    try {
        const doc = await task.promise;
        return { doc, close: () => task.destroy().catch(() => undefined) };
    } catch (e) {
        await task.destroy().catch(() => undefined);
        const name = e instanceof Error ? e.name : '';
        if (name === 'PasswordException') throw new ExtractFault('password-required', 'The PDF is protected by a password. Passwords are never tried.');
        if (name === 'InvalidPDFException' || name === 'FormatError' || name === 'MissingPDFException') throw new ExtractFault('corrupt', 'The PDF is damaged or truncated and cannot be parsed.');
        throw new ExtractFault('corrupt', `The PDF could not be opened: ${e instanceof Error ? e.message.slice(0, 200) : 'unknown error'}`);
    }
}

function isText(item: PdfTextItem | { type: string }): item is PdfTextItem {
    return typeof (item as PdfTextItem).str === 'string';
}

/** Text of one page in content order, with a line break at each reported end of line or large vertical jump. */
async function pageText(page: PdfPage): Promise<string> {
    const content = await page.getTextContent({ includeMarkedContent: false, disableNormalization: false });
    let out = '';
    let lastY: number | undefined;
    for (const item of content.items) {
        if (!isText(item)) continue;
        const y = item.transform[5];
        if (lastY !== undefined && out !== '' && !out.endsWith('\n') && Math.abs(y - lastY) > Math.max(2, Math.abs(item.transform[3]) * 0.6)) out += '\n';
        out += item.str;
        lastY = y;
        if (item.hasEOL) { out += '\n'; lastY = undefined; }
    }
    return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function annotationText(page: PdfPage): Promise<string[]> {
    const lines: string[] = [];
    const annotations = await page.getAnnotations({ intent: 'display' });
    for (const a of annotations.slice(0, 500)) {
        if (a.subtype === 'Widget' && a.fieldName) {
            const raw = a.fieldValue ?? a.buttonValue;
            const value = Array.isArray(raw) ? raw.join(', ') : raw === undefined || raw === null ? '' : String(raw);
            if (value !== '' && value !== 'Off') lines.push(`[form field ${a.fieldName}: ${value}]`);
        } else if (a.subtype === 'Link') {
            const url = a.url ?? a.unsafeUrl;
            if (url && /^(https?:|mailto:)/i.test(url)) lines.push(`[link: ${url}]`);
        } else if (a.subtype !== 'Popup') {
            const text = a.contentsObj?.str ?? a.contents ?? '';
            if (text) lines.push(`[annotation ${a.subtype}: ${text.replace(/\s+/g, ' ').trim()}]`);
        }
    }
    return lines;
}

async function readInfo(ctx: Ctx, doc: PdfDocument): Promise<void> {
    ctx.structure.pages = doc.numPages;
    ctx.meta('pages', doc.numPages);
    try {
        const { info } = await doc.getMetadata();
        const keys: Record<string, string> = { Title: 'title', Author: 'author', Subject: 'subject', Keywords: 'keywords', Creator: 'creator', Producer: 'producer', CreationDate: 'created', ModDate: 'modified', PDFFormatVersion: 'pdfVersion' };
        for (const [key, name] of Object.entries(keys)) {
            const v = info[key];
            if (typeof v === 'string') ctx.meta(name, v);
        }
        if (info.IsAcroFormPresent === true) ctx.meta('hasForm', true);
        if (info.IsXFAPresent === true) ctx.meta('hasXfa', true);
    } catch {
        ctx.warn('The document information dictionary could not be read.');
    }
}

async function readOutline(ctx: Ctx, doc: PdfDocument): Promise<void> {
    let root: PdfOutlineItem[] | null = null;
    try { root = await doc.getOutline(); } catch { ctx.warn('The document outline could not be read.'); }
    if (!root) return;
    const out: OutlineItem[] = [];
    const stack: { item: PdfOutlineItem; level: number }[] = [];
    for (let i = root.length - 1; i >= 0; i--) stack.push({ item: root[i], level: 1 });
    while (stack.length && out.length < MAX_OUTLINE_ITEMS) {
        ctx.check();
        const { item, level } = stack.pop() as { item: PdfOutlineItem; level: number };
        let target: number | undefined;
        try {
            const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
            if (Array.isArray(dest) && dest[0] !== null && typeof dest[0] === 'object') target = (await doc.getPageIndex(dest[0])) + 1;
            else if (Array.isArray(dest) && typeof dest[0] === 'number') target = dest[0] + 1;
        } catch { target = undefined; }
        out.push({ level, title: item.title.replace(/\s+/g, ' ').trim(), ...(target !== undefined ? { target } : {}) });
        if (level < 16) for (let i = item.items.length - 1; i >= 0; i--) stack.push({ item: item.items[i], level: level + 1 });
    }
    if (out.length >= MAX_OUTLINE_ITEMS) ctx.more(`The outline is cut at ${MAX_OUTLINE_ITEMS} items.`);
    if (out.length) ctx.structure.outline = out;
}

async function sampleHasText(ctx: Ctx, doc: PdfDocument): Promise<boolean> {
    const n = Math.min(doc.numPages, SAMPLE_PAGES);
    for (let p = 1; p <= n; p++) {
        ctx.check();
        const page = await doc.getPage(p);
        const text = await pageText(page);
        page.cleanup();
        if (text.replace(/\s/g, '').length > 0) return true;
    }
    return false;
}

export const pdfExtractor: Extractor = {
    async describe(ctx) {
        const { doc, close } = await openPdf(ctx);
        try {
            await readInfo(ctx, doc);
            await readOutline(ctx, doc);
            const hasText = doc.numPages === 0 ? false : await sampleHasText(ctx, doc);
            ctx.meta('textLayer', hasText ? 'present' : 'absent');
            if (!hasText && doc.numPages > 0) ctx.warn('No text layer was found in the first pages: this PDF looks scanned. It needs OCR, which is not done here.');
        } finally {
            await close();
        }
    },

    async read(ctx) {
        const { doc, close } = await openPdf(ctx);
        try {
            await readInfo(ctx, doc);
            await readOutline(ctx, doc);
            const total = doc.numPages;
            const sel = ctx.selector.pages;
            const first = Math.max(1, sel ? sel[0] : 1);
            const hardLast = Math.min(total, sel ? sel[1] : total);
            const last = Math.min(hardLast, first + ctx.limits.maxPages - 1);
            if (last < hardLast) ctx.more(`Only ${ctx.limits.maxPages} pages are read per call; ask for pages ${last + 1}-${hardLast} next.`);
            let anyText = false;
            let readTo = first - 1;
            for (let p = first; p <= last && !ctx.sink.full; p++) {
                ctx.check();
                const page = await doc.getPage(p);
                let text = '';
                let notes: string[] = [];
                try {
                    text = await pageText(page);
                    notes = await annotationText(page);
                } finally {
                    page.cleanup();
                }
                if (text.replace(/\s/g, '') !== '') anyText = true;
                ctx.sink.line(`--- page ${p} of ${total} ---`);
                if (text) ctx.sink.line(text);
                for (const n of notes) ctx.sink.line(n);
                ctx.sink.line();
                readTo = p;
            }
            if (ctx.sink.truncated && readTo < last) ctx.more(`Output stopped on page ${readTo}. Continue with pages ${readTo + 1}-${hardLast}.`);
            ctx.meta('pagesRead', `${first}-${readTo}`);
            ctx.meta('textLayer', anyText ? 'present' : 'absent');
            if (!anyText && last >= first) ctx.warn('No text layer was found on the pages read: this PDF looks scanned. It needs OCR, which is not done here.');
            ctx.cover('text layer', anyText ? 'yes' : 'no');
            ctx.cover('outline', ctx.structure.outline ? 'yes' : 'no');
            ctx.cover('annotations', 'yes');
            ctx.cover('form field values', 'yes');
            ctx.cover('images', 'no');
            ctx.cover('OCR of scanned pages', 'no');
        } finally {
            await close();
        }
    },
};
