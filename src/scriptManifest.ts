/**
 * The ordered list of files a viewer page loads, read from webview/scripts.json at the moment a page is opened.
 * Reading it from disk (not from code) keeps the page in step with the assets next to it, even when this host
 * is older than the files on disk. No editor API is used here, so it is unit tested.
 */
export interface ScriptManifest {
    styles: string[];
    richStyles: string[];
    preLibs: string[];
    libs: string[];
    markdown: { libs: string[]; scripts: string[] };
    notebook: { libs: string[]; scripts: string[] };
    markdownScript: string;
    scripts: string[];
    tailLibs: string[];
    viewer: string;
}

const LIST_KEYS = ['styles', 'richStyles', 'preLibs', 'libs', 'scripts', 'tailLibs'] as const;

function isStringList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((item) => typeof item === 'string' && /^[A-Za-z0-9_./-]+$/.test(item) && !item.includes('..'));
}

function isGroup(value: unknown): value is { libs: string[]; scripts: string[] } {
    const group = value as { libs?: unknown; scripts?: unknown } | null;
    return typeof group === 'object' && group !== null && isStringList(group.libs) && isStringList(group.scripts);
}

/** Parses the manifest text. Throws a readable error when it is not the expected shape. */
export function parseScriptManifest(text: string): ScriptManifest {
    const data = JSON.parse(text) as Record<string, unknown>;
    for (const key of LIST_KEYS) {
        if (!isStringList(data[key])) throw new Error(`scripts.json: "${key}" must be a list of file paths.`);
    }
    if (!isGroup(data.markdown) || !isGroup(data.notebook)) throw new Error('scripts.json: "markdown" and "notebook" need "libs" and "scripts".');
    if (!isStringList([data.markdownScript]) || !isStringList([data.viewer])) throw new Error('scripts.json: "markdownScript" and "viewer" must be file paths.');
    return data as unknown as ScriptManifest;
}

/** The kind of page a file extension gets: Markdown and notebooks carry extra libraries. */
export type PageKind = 'markdown' | 'notebook' | 'plain';

export function pageKindOf(fileExtension: string): PageKind {
    // A standalone Mermaid file is drawn by the Markdown viewer, so its page carries the diagram library too.
    if (fileExtension === 'md' || fileExtension === 'markdown' || fileExtension === 'mmd' || fileExtension === 'mermaid') return 'markdown';
    return fileExtension === 'ipynb' ? 'notebook' : 'plain';
}

/** The scripts of a page in load order: the pre-config group, then everything after the inline configuration, ending with the viewer. */
export function pageScripts(manifest: ScriptManifest, kind: PageKind): { before: string[]; after: string[]; viewer: string } {
    const group = kind === 'markdown' ? manifest.markdown : kind === 'notebook' ? manifest.notebook : { libs: [], scripts: [] };
    // Markdown loads its three code, maths and diagram libraries first and its own scripts after md.js. Notebooks do the same with theirs.
    const richLibs = group.libs;
    return {
        before: manifest.preLibs,
        after: [...manifest.libs, ...richLibs, manifest.markdownScript, ...group.scripts, ...manifest.scripts, ...manifest.tailLibs],
        viewer: manifest.viewer,
    };
}

/** Every file of every page kind, once each, in a stable order. Used for the build id and the static checks. */
export function allManifestFiles(manifest: ScriptManifest): string[] {
    const files = [
        ...manifest.styles, ...manifest.richStyles, ...manifest.preLibs, ...manifest.libs, ...manifest.markdown.libs, ...manifest.notebook.libs,
        manifest.markdownScript, ...manifest.markdown.scripts, ...manifest.notebook.scripts, ...manifest.scripts, ...manifest.tailLibs, manifest.viewer,
    ];
    return [...new Set(files)];
}

/** The webview's own source files (not libraries): the ones a host and a page must agree on. */
export function sourceFiles(manifest: ScriptManifest): string[] {
    return allManifestFiles(manifest).filter((file) => !file.startsWith('libs/'));
}
