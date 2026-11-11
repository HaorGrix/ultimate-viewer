import * as vscode from 'vscode';
import { saveExport } from './exportFile';
import { PrintCopies, PrintIo } from './printTemp';

export type PrintOutcome =
    | { type: 'printOpened'; name: string }
    | { type: 'printSaved'; name: string }
    | { type: 'printCancelled' };

/** Temporary files exist only on a desktop editor that runs next to the person: a remote or browser editor cannot open a local app. */
export function canUseTempFiles(): boolean {
    return vscode.env.uiKind === vscode.UIKind.Desktop && !vscode.env.remoteName;
}

/** The real file system, loaded only when a print copy is written (the browser build never reaches this). */
export async function nodeIo(): Promise<PrintIo> {
    const [fs, os, path, crypto] = await Promise.all([import('fs/promises'), import('os'), import('path'), import('crypto')]);
    return {
        makeDir: () => fs.mkdtemp(path.join(os.tmpdir(), 'uv-print-')),
        join: (folder, name) => path.join(folder, name),
        write: (file, data) => fs.writeFile(file, data, { mode: 0o600 }),
        remove: (file) => fs.unlink(file),
        removeDir: (folder) => fs.rmdir(folder),
        randomHex: async (bytes) => crypto.randomBytes(bytes).toString('hex'),
    };
}

/**
 * Prints a PDF made by the webview. The editor's webview cannot show the system print dialog, so the copy is written to a
 * temporary file and opened in the operating system's PDF app, where the native dialog is available. When that is not
 * possible (browser build, remote window, no app opened) the person is asked where to save it instead.
 */
export async function printDocument(
    source: vscode.Uri,
    name: string,
    data: Uint8Array,
    copies: () => Promise<PrintCopies>,
    log: (message: string) => void,
    /**
     * Test-only seam, passed only when the test runner sets ULTIMATE_VIEWER_TESTING=1. It receives the temporary copy's
     * path instead of the operating system opening a PDF app, so automated runs never launch one. Production passes nothing.
     */
    onTestCopy?: (file: string) => void
): Promise<PrintOutcome> {
    if (canUseTempFiles()) {
        try {
            const file = await (await copies()).create(name, data);
            if (onTestCopy) {
                onTestCopy(file);
                return { type: 'printOpened', name };
            }
            if (await vscode.env.openExternal(vscode.Uri.file(file))) return { type: 'printOpened', name };
            log('No application opened the print copy; offering to save it instead.');
        } catch (error) {
            log(`Could not open a temporary print copy: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    const saved = await saveExport(source, name, 'pdf', data);
    if (saved.type === 'exportFailed') throw new Error(saved.message);
    return saved.type === 'exportSaved' ? { type: 'printSaved', name: saved.name } : { type: 'printCancelled' };
}
