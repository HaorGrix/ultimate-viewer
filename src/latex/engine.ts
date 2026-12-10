import { delimiter, join } from 'node:path';
import { accessSync, constants } from 'node:fs';

export type LatexEngineId = 'tectonic' | 'latexmk';
export type LatexEnginePreference = 'auto' | LatexEngineId;

export interface FoundEngine {
    readonly id: LatexEngineId;
    readonly command: string;
}

/** Folders that hold TeX tools on macOS even when the editor was started from the Dock with a short PATH. */
const EXTRA_DIRS = ['/opt/homebrew/bin', '/usr/local/bin', '/Library/TeX/texbin', '/usr/texbin', '/usr/local/texlive/bin', '/snap/bin'];

export function findExecutable(name: string, pathValue: string | undefined, extraDirs: readonly string[] = EXTRA_DIRS, exists: (p: string) => boolean = isExecutable): string | undefined {
    const suffixes = process.platform === 'win32' ? ['.exe', ''] : [''];
    const dirs = [...(pathValue ?? '').split(delimiter).filter(Boolean), ...extraDirs];
    for (const dir of dirs) for (const suffix of suffixes) {
        const candidate = join(dir, name + suffix);
        if (exists(candidate)) return candidate;
    }
    return undefined;
}

function isExecutable(path: string): boolean {
    try { accessSync(path, constants.X_OK); return true; } catch { return false; }
}

/**
 * Picks the engine. "auto" prefers a full TeX Live or MacTeX install through latexmk (it handles every package and
 * class), and falls back to Tectonic. A named engine is used only if it exists.
 */
export function chooseEngine(preference: LatexEnginePreference, find: (name: string) => string | undefined): FoundEngine | undefined {
    const order: LatexEngineId[] = preference === 'auto' ? ['latexmk', 'tectonic'] : [preference];
    for (const id of order) {
        const command = find(id);
        if (command) return { id, command };
    }
    return undefined;
}

export interface BuildPlan {
    readonly command: string;
    readonly args: readonly string[];
    /** Where the engine writes main.pdf, main.log and main.synctex.gz. */
    readonly outDir: string;
}

/** Both engines keep going after an error and still write a PDF, as Overleaf does, so the page can be read while errors are fixed. The command line for one build of `mainFile` (a file name inside `cwd`). No shell is involved, so names with spaces are safe. */
export function buildPlan(engine: FoundEngine, mainFile: string, outDir: string): BuildPlan {
    if (engine.id === 'tectonic') {
        return { command: engine.command, outDir, args: ['-X', 'compile', '-Z', 'continue-on-errors', '--synctex', '--keep-logs', '--keep-intermediates', '--outdir', outDir, mainFile] };
    }
    return { command: engine.command, outDir, args: ['-pdf', '-f', '-no-shell-escape', '-interaction=nonstopmode', '-file-line-error', '-synctex=1', `-outdir=${outDir}`, mainFile] };
}

/** The install hint shown when no engine is found. */
export function installHint(platform: NodeJS.Platform): string {
    if (platform === 'darwin') return 'Install Tectonic with "brew install tectonic", or install MacTeX.';
    if (platform === 'win32') return 'Install Tectonic with "scoop install tectonic", or install MiKTeX or TeX Live.';
    return 'Install Tectonic from your package manager (or https://tectonic-typesetting.github.io), or install TeX Live.';
}
