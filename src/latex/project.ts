import { dirname, isAbsolute, join, normalize } from 'node:path';

/** What the build needs to read project files. Injected so the logic is testable without a disk. */
export interface ProjectFs {
    read(path: string): string | undefined;
    list(dir: string): readonly string[];
}

const MAGIC_ROOT = /^\s*%\s*!\s*T[eE]X\s+root\s*=\s*(.+?)\s*$/m;
const DOCUMENT_CLASS = /^[^%\n]*\\documentclass\b/m;
const INPUT_COMMAND = /\\(?:input|include|subfile|import\{[^}]*\})\s*\{([^}]+)\}/g;

/** True when the text is a complete document (it has \documentclass outside a comment). */
export function isRootDocument(text: string): boolean {
    return DOCUMENT_CLASS.test(text);
}

/** The root file named by a "% !TEX root = ../main.tex" comment near the top, resolved against the file's folder. */
export function magicRoot(text: string, file: string): string | undefined {
    const m = MAGIC_ROOT.exec(text.split('\n').slice(0, 20).join('\n'));
    if (!m) return undefined;
    return normalize(isAbsolute(m[1]) ? m[1] : join(dirname(file), m[1]));
}

/** The files an input/include command pulls in, as written (no extension fixing). */
export function includedFiles(text: string): string[] {
    const out: string[] = [];
    const stripped = text.replace(/(^|[^\\])%.*$/gm, '$1');
    for (const m of stripped.matchAll(INPUT_COMMAND)) for (const part of m[1].split(',')) out.push(part.trim());
    return out;
}

export function resolveIncluded(name: string, rootDir: string): string {
    const withExt = /\.[A-Za-z0-9]+$/.test(name) ? name : `${name}.tex`;
    return normalize(isAbsolute(withExt) ? withExt : join(rootDir, withExt));
}

/**
 * Finds the file to build for `file`.
 * 1. A "% !TEX root" comment wins.
 * 2. A file that has \documentclass is its own root.
 * 3. Otherwise the nearest root in the same folder or a parent that includes this file, else the nearest root document.
 */
export function findRoot(file: string, fs: ProjectFs): string | undefined {
    const text = fs.read(file);
    if (text === undefined) return undefined;
    const magic = magicRoot(text, file);
    if (magic && fs.read(magic) !== undefined) return magic;
    if (isRootDocument(text)) return file;
    let dir = dirname(file);
    for (let depth = 0; depth < 4; depth++) {
        const roots = fs.list(dir).filter((f) => f.endsWith('.tex')).map((f) => join(dir, f)).filter((f) => f !== file && isRootDocument(fs.read(f) ?? ''));
        const including = roots.find((root) => includedFiles(fs.read(root) ?? '').some((name) => resolveIncluded(name, dirname(root)) === file));
        if (including) return including;
        if (roots.length > 0 && depth === 0) return roots[0];
        const parent = dirname(dir);
        if (parent === dir) break;
        dir = parent;
    }
    return undefined;
}

/** Every .tex and .bib file the root pulls in, depth first, root first. Cycles and missing files are skipped. */
export function projectFiles(root: string, fs: ProjectFs): string[] {
    const seen = new Set<string>();
    const order: string[] = [];
    const visit = (file: string): void => {
        if (seen.has(file)) return;
        seen.add(file);
        const text = fs.read(file);
        if (text === undefined) return;
        order.push(file);
        for (const name of includedFiles(text)) visit(resolveIncluded(name, dirname(root)));
    };
    visit(root);
    return order;
}

const BIB_COMMAND = /\\(?:bibliography|addbibresource)(?:\[[^\]]*\])?\s*\{([^}]+)\}/g;

/** The .bib files a document names. */
export function bibliographyFiles(text: string, rootDir: string): string[] {
    const stripped = text.replace(/(^|[^\\])%.*$/gm, '$1');
    const out: string[] = [];
    for (const m of stripped.matchAll(BIB_COMMAND)) for (const part of m[1].split(',')) {
        const name = part.trim();
        out.push(normalize(isAbsolute(name) ? name : join(rootDir, /\.bib$/.test(name) ? name : `${name}.bib`)));
    }
    return out;
}
