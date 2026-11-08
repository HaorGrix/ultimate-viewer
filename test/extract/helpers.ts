import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
import { extract, type ExtractOptions, type ExtractOutcome, type ExtractSuccess, type Selector } from '../../src/extract';

export const FIXTURES = join(__dirname, 'fixtures');
export const EDGE = join(__dirname, '..', 'fixtures', 'edge');
export const ARCHIVES = join(__dirname, '..', 'fixtures', 'archives');

export function fixturePath(name: string): string {
    return join(FIXTURES, name);
}

export function fixtureBytes(name: string): Uint8Array {
    return new Uint8Array(readFileSync(fixturePath(name)));
}

export function ok(r: ExtractOutcome): ExtractSuccess {
    if (!r.ok) throw new Error(`expected success, got ${r.error.code}: ${r.error.message}`);
    return r;
}

export async function extractFixture(name: string, options: ExtractOptions & { selector?: Selector } = {}): Promise<ExtractSuccess> {
    return ok(await extract(fixturePath(name), options));
}

export interface ZipFile {
    data: string | Uint8Array;
    store?: boolean;
}

/** Builds a ZIP in memory. Entry names are used verbatim, including hostile ones. */
export async function makeZip(entries: Record<string, string | Uint8Array | ZipFile>): Promise<Uint8Array> {
    const zip = new JSZip();
    for (const [name, value] of Object.entries(entries)) {
        const f = typeof value === 'string' || value instanceof Uint8Array ? { data: value } : value;
        zip.file(name, f.data, { compression: f.store ? 'STORE' : 'DEFLATE', createFolders: false });
    }
    return new Uint8Array(await zip.generateAsync({ type: 'uint8array', platform: 'UNIX' }));
}

export const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';
const DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** A minimal .docx around the given body XML (and optional extra parts). */
export async function makeDocx(bodyXml: string, extra: Record<string, string | Uint8Array> = {}, documentWrapper?: (body: string) => string): Promise<Uint8Array> {
    const doc = documentWrapper ? documentWrapper(bodyXml) : `${DECL}<w:document ${W_NS}><w:body>${bodyXml}</w:body></w:document>`;
    return makeZip({
        '[Content_Types].xml': `${DECL}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>`,
        '_rels/.rels': `${DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
        'word/document.xml': doc,
        ...extra,
    });
}

export const para = (text: string, pPr = ''): string => `<w:p>${pPr ? `<w:pPr>${pPr}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

/** Resident set size in MiB. */
export function rssMiB(): number {
    return process.memoryUsage().rss / (1024 * 1024);
}

/** Runs `fn`, returns its result with elapsed milliseconds and the RSS growth in MiB (peak is sampled every 20 ms). */
export async function measure<T>(fn: () => Promise<T>): Promise<{ result: T; ms: number; growthMiB: number }> {
    const before = rssMiB();
    let peak = before;
    const timer = setInterval(() => { peak = Math.max(peak, rssMiB()); }, 20);
    const t0 = performance.now();
    try {
        const result = await fn();
        peak = Math.max(peak, rssMiB());
        return { result, ms: performance.now() - t0, growthMiB: peak - before };
    } finally {
        clearInterval(timer);
    }
}
