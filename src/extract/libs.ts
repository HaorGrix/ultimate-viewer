import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { runInThisContext } from 'node:vm';
import { ExtractFault } from './errors';
import { installNodeCompat } from './nodeCompat';

/**
 * Loaders for the libraries vendored in src/webview/libs (hash-pinned in MANIFEST.json). The same files serve the
 * webview and this headless core, so there is one reviewed copy. Each loader caches its module per process.
 */

const cache = new Map<string, unknown>();

export function resolveLibDir(explicit?: string): string {
    const candidates = [
        explicit,
        process.env.UV_LIBS_DIR,
        join(__dirname, '..', 'webview', 'libs'),
        join(__dirname, '..', '..', 'src', 'webview', 'libs'),
        join(__dirname, '..', '..', '..', 'src', 'webview', 'libs'),
        join(__dirname, 'libs'),
    ];
    for (const c of candidates) {
        if (c && existsSync(join(c, 'pdf.esm.min.js'))) return resolve(c);
    }
    throw new ExtractFault('unsupported', 'The vendored libraries folder (src/webview/libs) was not found next to the extension.');
}

/** The webview folder that holds the pure UMD helpers (dataFormat.js, avroReader.js) next to libs/. */
export function webviewDir(libDir: string): string {
    return resolve(libDir, '..');
}

function requireFrom(dir: string, file: string): unknown {
    const key = `cjs:${join(dir, file)}`;
    if (!cache.has(key)) cache.set(key, createRequire(join(dir, 'x.js'))(join(dir, file)));
    return cache.get(key);
}

export function loadUmd<T>(dir: string, file: string): T {
    return requireFrom(dir, file) as T;
}

/** Runs a vendored IIFE bundle that defines one global (for example `var UVParquetLib = ...`) and returns that global. */
export function loadIife<T>(libDir: string, file: string, globalName: string): T {
    const key = `iife:${file}`;
    if (!cache.has(key)) {
        const code = readFileSync(join(libDir, file), 'utf8');
        cache.set(key, runInThisContext(`${code}\n;${globalName}`, { filename: file }));
    }
    return cache.get(key) as T;
}

export interface PdfJsModule {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument(params: Record<string, unknown>): { promise: Promise<PdfDocument>; destroy(): Promise<void> };
    PasswordException: new (...args: never[]) => Error;
}

export interface PdfDocument {
    numPages: number;
    getPage(n: number): Promise<PdfPage>;
    getMetadata(): Promise<{ info: Record<string, unknown>; metadata: { getAll(): Record<string, unknown> } | null }>;
    getOutline(): Promise<PdfOutlineItem[] | null>;
    getDestination(id: string): Promise<unknown[] | null>;
    getPageIndex(ref: unknown): Promise<number>;
}

export interface PdfOutlineItem {
    title: string;
    dest: string | unknown[] | null;
    items: PdfOutlineItem[];
}

export interface PdfTextItem {
    str: string;
    transform: number[];
    hasEOL?: boolean;
}

export interface PdfAnnotation {
    subtype: string;
    contentsObj?: { str: string };
    contents?: string;
    fieldType?: string;
    fieldName?: string;
    fieldValue?: unknown;
    buttonValue?: unknown;
    checkBox?: boolean;
    radioButton?: boolean;
    url?: string;
    unsafeUrl?: string;
    titleObj?: { str: string };
}

export interface PdfPage {
    getTextContent(params?: Record<string, unknown>): Promise<{ items: (PdfTextItem | { type: string })[] }>;
    getAnnotations(params?: Record<string, unknown>): Promise<PdfAnnotation[]>;
    cleanup(): void;
}

let pdfPromise: Promise<PdfJsModule> | undefined;

/**
 * An ES module as a data: URL built from the pinned file. Node before 22.7 treats a .js file without
 * "type": "module" as CommonJS and refuses these two, and the vendored bytes must not change, so the module type
 * is carried by the URL instead of the file name.
 */
function moduleUrl(libDir: string, file: string): string {
    return `data:text/javascript;base64,${readFileSync(join(libDir, file)).toString('base64')}`;
}

/** Loads the vendored pdf.js (ESM) once. Its canvas polyfill warnings are silenced: nothing is ever rendered here. */
export function loadPdfJs(libDir: string): Promise<PdfJsModule> {
    if (!pdfPromise) {
        pdfPromise = (async () => {
            const warn = console.warn;
            const log = console.log;
            console.warn = () => undefined;
            console.log = () => undefined;
            try {
                installNodeCompat();
                const mod = (await import(moduleUrl(libDir, 'pdf.esm.min.js'))) as PdfJsModule;
                mod.GlobalWorkerOptions.workerSrc = moduleUrl(libDir, 'pdf.worker.esm.min.js');
                return mod;
            } finally {
                console.warn = warn;
                console.log = log;
            }
        })();
        pdfPromise.catch(() => { pdfPromise = undefined; });
    }
    return pdfPromise;
}
